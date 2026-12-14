/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Tenant branding is injected as RGB triplets at runtime (core/branding).
        brand: {
          DEFAULT: "rgb(var(--brand-primary) / <alpha-value>)",
          accent: "rgb(var(--brand-accent) / <alpha-value>)",
          "accent-raw": "rgb(var(--brand-accent-raw) / <alpha-value>)",
          contrast: "rgb(var(--brand-primary-contrast) / <alpha-value>)",
          "accent-contrast": "rgb(var(--brand-accent-contrast) / <alpha-value>)",
        },
      },
      fontFamily: {
        sans: ["Inter", "'Noto Sans Bengali'", "'Hind Siliguri'", "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
};
