import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@/i18n";
import { MemoryRouter } from "react-router-dom";
import { DataTable } from "@/ui/DataTable";
import { Button, EmptyState } from "@/ui/primitives";
import { JsonDiff } from "@/ui/JsonDiff";
import { QueryState } from "@/core/feedback";
import { ToastProvider } from "@/ui/Toast";

describe("DataTable", () => {
  const columns = [
    { key: "name", header: "Name", cell: (r: { id: string; name: string }) => r.name },
  ];
  it("renders rows in an accessible table", () => {
    render(<DataTable caption="People" columns={columns} rows={[{ id: "1", name: "Rahim" }]} rowKey={(r) => r.id} />);
    expect(screen.getByRole("table", { name: "People" })).toBeInTheDocument();
    expect(screen.getAllByText("Rahim").length).toBeGreaterThan(0);
  });
  it("shows the empty state when there are no rows", () => {
    render(<DataTable caption="People" columns={columns} rows={[]} rowKey={(r) => r.id} empty={<EmptyState title="Nobody yet" />} />);
    expect(screen.getByText("Nobody yet")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});

describe("Button", () => {
  it("is disabled and busy while loading", async () => {
    const onClick = vi.fn();
    render(<Button loading onClick={onClick}>Save</Button>);
    const btn = screen.getByRole("button", { name: "Save" });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute("aria-busy", "true");
    await userEvent.click(btn);
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe("QueryState", () => {
  function wrap(ui: React.ReactNode) {
    return render(<MemoryRouter><ToastProvider dismissLabel="Close">{ui}</ToastProvider></MemoryRouter>);
  }
  it("shows a loading status", () => {
    wrap(<QueryState isLoading error={null}><p>content</p></QueryState>);
    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.queryByText("content")).not.toBeInTheDocument();
  });
  it("shows the error with a working retry", async () => {
    const retry = vi.fn();
    wrap(<QueryState isLoading={false} error={{ code: "42501", message: "permission denied: audit.read" }} onRetry={retry}><p>content</p></QueryState>);
    expect(screen.getByRole("alert")).toHaveTextContent("permission denied: audit.read");
    await userEvent.click(screen.getByRole("button"));
    expect(retry).toHaveBeenCalledOnce();
  });
  it("renders content when ready", () => {
    wrap(<QueryState isLoading={false} error={null}><p>content</p></QueryState>);
    expect(screen.getByText("content")).toBeInTheDocument();
  });
});

describe("JsonDiff", () => {
  it("shows only changed fields and hides bookkeeping columns", () => {
    render(<JsonDiff labels={{ before: "Before", after: "After" }}
      before={{ status: "active", name: "A", updated_at: "1" }}
      after={{ status: "suspended", name: "A", updated_at: "2" }} />);
    expect(screen.getByText("status")).toBeInTheDocument();
    expect(screen.queryByText("name")).not.toBeInTheDocument();
    expect(screen.queryByText("updated_at")).not.toBeInTheDocument();
  });
});

describe("idle sign-out", () => {
  it("signs out after the configured idle time and resets on activity", async () => {
    vi.useFakeTimers();
    const signOut = vi.fn(() => Promise.resolve());
    vi.doMock("@/core/auth", () => ({ useAuth: () => ({ signOut, session: { user: { id: "u" } } }) }));
    const { useIdleSignOut } = await import("@/core/useIdleSignOut");
    const { renderHook } = await import("@testing-library/react");
    const assign = vi.fn();
    Object.defineProperty(window, "location", { value: { ...window.location, assign }, writable: true });
    renderHook(() => useIdleSignOut(5));
    vi.advanceTimersByTime(4 * 60_000);
    window.dispatchEvent(new Event("keydown"));
    vi.advanceTimersByTime(4 * 60_000);
    expect(signOut).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000 + 1);
    expect(signOut).toHaveBeenCalledOnce();
    vi.useRealTimers();
    vi.doUnmock("@/core/auth");
  });
});
