#!/usr/bin/env python3
"""
Local stand-in for the parts of the Supabase HTTP API the web app uses, backed
by the REAL migrated PostgreSQL database. Every request runs as the
`authenticated` role with `request.jwt.claims` set (as PostgREST does), so RLS,
RPC permission checks and the access token hook are all the real thing.

DEVELOPMENT / UI-TESTING ONLY. Tokens are unsigned; never expose this.

  python3 scripts/dev/local_api.py --db memberhub_dev --port 54321
"""
import argparse
import base64
import json
import re
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qsl, urlsplit

import psycopg

DB = None
IDENT = re.compile(r"^[a-z_][a-z0-9_]*$")


def b64(obj) -> str:
    return base64.urlsafe_b64encode(json.dumps(obj).encode()).decode().rstrip("=")


def conn():
    return psycopg.connect(dbname=DB, user="postgres", host="/var/run/postgresql", autocommit=False)


def issue_session(user_id: str, aal: str = "aal2") -> dict:
    """Builds a session using the real custom_access_token_hook for claims."""
    with conn() as c:
        email = c.execute("select email from auth.users where id = %s", (user_id,)).fetchone()[0]
        event = {"user_id": user_id, "claims": {"sub": user_id, "role": "authenticated", "aal": aal, "email": email}}
        claims = c.execute("select public.custom_access_token_hook(%s::jsonb) -> 'claims'", (json.dumps(event),)).fetchone()[0]
    now = int(time.time())
    claims.update({"exp": now + 3600, "iat": now, "amr": [{"method": "password", "timestamp": now}]})
    token = f"{b64({'alg': 'none', 'typ': 'JWT'})}.{b64(claims)}.local"
    return {
        "access_token": token, "token_type": "bearer", "expires_in": 3600, "expires_at": now + 3600,
        "refresh_token": f"{user_id}:{aal}",
        "user": {"id": user_id, "aud": "authenticated", "role": "authenticated", "email": email,
                 "app_metadata": {"provider": "email"}, "user_metadata": {},
                 "factors": [{"id": "local-totp", "factor_type": "totp", "status": "verified"}] if aal == "aal2" else []},
    }


def claims_from(headers) -> dict:
    auth = headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        return {"role": "anon"}
    parts = auth[7:].split(".")
    if len(parts) != 3 or parts[2] != "local":
        return {"role": "anon"}
    pad = parts[1] + "=" * (-len(parts[1]) % 4)
    return json.loads(base64.urlsafe_b64decode(pad))


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):  # quieter output
        pass

    def cors(self):
        self.send_header("Access-Control-Allow-Origin", self.headers.get("Origin") or "*")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS")
        self.send_header("Access-Control-Expose-Headers", "Content-Range")

    def reply(self, status, body=None, extra=None):
        data = b"" if body is None else json.dumps(body, default=str).encode()
        self.send_response(status)
        self.cors()
        self.send_header("Content-Type", "application/json")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(data)

    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(n) or b"{}") if n else {}

    def do_OPTIONS(self):
        self.send_response(204)
        self.cors()
        self.end_headers()

    # ------------------------------------------------------------------ dispatch
    def do_GET(self):
        self.route("GET")

    def do_POST(self):
        self.route("POST")

    def do_PATCH(self):
        self.route("PATCH")

    def route(self, method):
        url = urlsplit(self.path)
        try:
            if url.path.startswith("/auth/v1/"):
                return self.auth(method, url)
            if url.path.startswith("/rest/v1/rpc/"):
                return self.rpc(url.path.rsplit("/", 1)[1])
            if url.path.startswith("/rest/v1/"):
                return self.table(method, url.path.split("/")[3], url.query)
            self.reply(404, {"message": "not found"})
        except psycopg.Error as e:
            diag = e.diag
            self.reply(400 if (diag.sqlstate or "").startswith(("22", "23")) else 403 if diag.sqlstate == "42501" else 400,
                       {"code": diag.sqlstate, "message": diag.message_primary, "details": None, "hint": None})

    # ------------------------------------------------------------------ auth
    def auth(self, method, url):
        q = dict(parse_qsl(url.query))
        if url.path == "/auth/v1/token" and q.get("grant_type") == "password":
            b = self.body()
            with conn() as c:
                row = c.execute("select id from auth.users where email = lower(%s)", (b.get("email", ""),)).fetchone()
            if not row or b.get("password") != "demo-password":
                return self.reply(400, {"error": "invalid_grant", "error_description": "Invalid login credentials"})
            return self.reply(200, issue_session(str(row[0])))
        if url.path == "/auth/v1/token" and q.get("grant_type") == "refresh_token":
            uid, aal = self.body().get("refresh_token", ":").split(":")
            return self.reply(200, issue_session(uid, aal or "aal2"))
        if url.path == "/auth/v1/user":
            claims = claims_from(self.headers)
            return self.reply(200, issue_session(claims["sub"], claims.get("aal", "aal1"))["user"])
        if url.path == "/auth/v1/logout":
            return self.reply(204)
        if url.path == "/auth/v1/factors" or url.path.startswith("/auth/v1/factors"):
            return self.reply(200, {"all": [], "totp": []})
        return self.reply(404, {"message": "auth endpoint not emulated"})

    # ------------------------------------------------------------------ helpers
    def run(self, sql, params=()):
        claims = claims_from(self.headers)
        role = "authenticated" if claims.get("role") == "authenticated" else "anon"
        headers = json.dumps({"user-agent": self.headers.get("User-Agent", ""), "x-forwarded-for": "127.0.0.1"})
        with conn() as c:
            c.execute("select set_config('request.jwt.claims', %s, true), set_config('request.headers', %s, true)",
                      (json.dumps(claims), headers))
            c.execute(f"set local role {role}")
            rows = c.execute(sql, params).fetchall()
            c.commit()
            return rows

    def schema(self, header):
        s = self.headers.get(header) or "public"
        if s not in ("public", "platform"):
            raise ValueError("schema not exposed")
        return s

    # ------------------------------------------------------------------ rpc
    def rpc(self, fn):
        if not IDENT.match(fn):
            return self.reply(404, {"message": "bad function"})
        schema = self.schema("Content-Profile")
        args = self.body()
        with conn() as c:
            info = c.execute(
                "select p.proretset, format_type(p.prorettype, null), "
                "coalesce(p.proargnames, '{}'), array(select format_type(t, null) from unnest(p.proargtypes) t) "
                "from pg_proc p join pg_namespace n on n.oid = p.pronamespace "
                "where n.nspname = %s and p.proname = %s limit 1", (schema, fn)).fetchone()
        if info:
            types = dict(zip(info[2], info[3]))
            names = [k for k in args if IDENT.match(k) and k in types]
            call = ", ".join(f"{k} => %s::{types[k]}" for k in names)
            vals = [json.dumps(args[k]) if types[k] in ("jsonb", "json") else args[k] for k in names]
        if not info:
            return self.reply(404, {"message": f"function {schema}.{fn} not found"})
        retset, rettype = info[0], info[1]
        if retset:
            rows = self.run(f"select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) from {schema}.{fn}({call}) r", vals)
        elif rettype == "void":
            self.run(f"select {schema}.{fn}({call})", vals)
            return self.reply(200, None)
        else:
            rows = self.run(f"select to_jsonb({schema}.{fn}({call}))", vals)
        return self.reply(200, rows[0][0])

    # ------------------------------------------------------------------ tables
    def table(self, method, name, query):
        if not IDENT.match(name):
            return self.reply(404, {"message": "bad table"})
        schema = self.schema("Accept-Profile" if method == "GET" else "Content-Profile")
        params = parse_qsl(query, keep_blank_values=True)
        select, where, order, limit, vals = "*", [], [], None, []
        for k, v in params:
            if k == "select":
                cols = [c.strip() for c in re.sub(r"\w+\([^()]*(\([^()]*\))?[^()]*\)", "", v).split(",") if c.strip()]
                select = ", ".join(c for c in cols if IDENT.match(c) or c == "*") or "*"
            elif k == "order":
                for part in v.split(","):
                    bits = part.split(".")
                    if IDENT.match(bits[0]):
                        order.append(f"{bits[0]} {'desc' if 'desc' in bits else 'asc'}{' nulls last' if 'nullslast' in bits else ''}")
            elif k == "limit":
                limit = int(v)
            elif IDENT.match(k):
                op, _, val = v.partition(".")
                sqlop = {"eq": "=", "neq": "<>", "gt": ">", "gte": ">=", "lt": "<", "lte": "<=", "ilike": "ilike"}.get(op)
                if op == "is":
                    where.append(f"{k} is {'null' if val == 'null' else 'not null' if val == 'not.null' else 'true'}")
                elif sqlop:
                    where.append(f"{k}::text {sqlop} %s")
                    vals.append(val.replace("*", "%"))
        sql_where = (" where " + " and ".join(where)) if where else ""
        if method == "PATCH":
            body = self.body()
            sets = ", ".join(f"{k} = %s" for k in body if IDENT.match(k))
            self.run(f"update {schema}.{name} set {sets}{sql_where}", [v for k, v in body.items() if IDENT.match(k)] + vals)
            return self.reply(204)
        offset = 0
        rng = self.headers.get("Range")
        if rng and re.match(r"^\d+-\d+$", rng):
            a, b = map(int, rng.split("-"))
            offset, limit = a, b - a + 1
        sql = f"select to_jsonb(t) from (select {select} from {schema}.{name}{sql_where}"
        if order:
            sql += " order by " + ", ".join(order)
        if limit is not None:
            sql += f" limit {limit} offset {offset}"
        sql += ") t"
        rows = [r[0] for r in self.run(sql, vals)]
        extra = {}
        if "count=exact" in (self.headers.get("Prefer") or ""):
            total = self.run(f"select count(*) from {schema}.{name}{sql_where}", vals)[0][0]
            extra["Content-Range"] = f"{offset}-{offset + max(len(rows) - 1, 0)}/{total}"
        if "vnd.pgrst.object" in (self.headers.get("Accept") or ""):
            if len(rows) != 1 and "maybe" not in (self.headers.get("Accept") or ""):
                return self.reply(406, {"code": "PGRST116", "message": "JSON object requested, multiple (or no) rows returned"})
            return self.reply(200, rows[0] if rows else None, extra)
        return self.reply(200, rows, extra)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", default="memberhub_dev")
    ap.add_argument("--port", type=int, default=54321)
    a = ap.parse_args()
    DB = a.db
    print(f"local API on http://localhost:{a.port} -> postgres db {DB}")
    ThreadingHTTPServer(("127.0.0.1", a.port), Handler).serve_forever()
