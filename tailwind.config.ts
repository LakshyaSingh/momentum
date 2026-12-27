import type { Config } from "tailwindcss";
import plugin from "tailwindcss/plugin";

const config: Config = {
  darkMode: ["class"],
  /*
   * Gate every `hover:` utility behind `@media (hover: hover)`. A touch tap
   * fires a synthetic hover, so ungated hover motion means a tapped row or
   * card animates as though the pointer were resting on it and then stays
   * stuck in that state until something else is touched.
   */
  future: { hoverOnlyWhenSupported: true },
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
    "./content/**/*.{ts,tsx}",
  ],
  theme: {
    container: {
      center: true,
      padding: "1.5rem",
      screens: {
        "2xl": "1400px",
      },
    },
    extend: {
      fontFamily: {
        sans: [
          "ui-sans-serif",
          "-apple-system",
          "BlinkMacSystemFont",
          "SF Pro Display",
          "Inter",
          "system-ui",
          "sans-serif",
        ],
        mono: [
          "ui-monospace",
          "SFMono-Regular",
          "Menlo",
          "Monaco",
          "Consolas",
          "monospace",
        ],
      },
      letterSpacing: {
        tighter: "-0.03em",
        tight: "-0.02em",
      },
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        // Text-only semantic colours, tuned per appearance for 4.5:1.
        success: "hsl(var(--success-text))",
        danger: "hsl(var(--danger-text))",
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        status: {
          applied: "hsl(var(--status-applied))",
          oa: "hsl(var(--status-oa))",
          screen: "hsl(var(--status-screen))",
          interview: "hsl(var(--status-interview))",
          final: "hsl(var(--status-final))",
          offer: "hsl(var(--status-offer))",
          rejected: "hsl(var(--status-rejected))",
          ghosted: "hsl(var(--status-ghosted))",
          withdrawn: "hsl(var(--status-withdrawn))",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 4px)",
        sm: "calc(var(--radius) - 8px)",
      },
      fontSize: {
        "display-xl": ["4rem", { lineHeight: "1.05", letterSpacing: "-0.04em", fontWeight: "600" }],
        "display-lg": ["3rem", { lineHeight: "1.05", letterSpacing: "-0.035em", fontWeight: "600" }],
        "display-md": ["2.25rem", { lineHeight: "1.1", letterSpacing: "-0.03em", fontWeight: "600" }],
        "display-sm": ["1.75rem", { lineHeight: "1.15", letterSpacing: "-0.025em", fontWeight: "600" }],
      },
      backdropBlur: {
        "3xl": "64px",
      },
      keyframes: {
        "float-slow": {
          "0%, 100%": { transform: "translateY(0) translateX(0)" },
          "50%": { transform: "translateY(-30px) translateX(20px)" },
        },
        "float-slow-reverse": {
          "0%, 100%": { transform: "translateY(0) translateX(0)" },
          "50%": { transform: "translateY(40px) translateX(-30px)" },
        },
      },
      animation: {
        "float-slow": "float-slow 18s ease-in-out infinite",
        "float-slow-reverse": "float-slow-reverse 22s ease-in-out infinite",
      },
    },
  },
  plugins: [
    require("tailwindcss-animate"),
    /*
     * Landing page only. `wide:` is where text sits beside the 3D scene; it
     * must match `portrait()` in components/landing/stage/engine.ts. `short:`
     * is a phone held sideways.
     */
    plugin(({ addVariant }) => {
      addVariant("wide", [
        "@media (min-width: 1024px) and (min-aspect-ratio: 9/10)",
        "@media (min-width: 560px) and (max-height: 600px) and (orientation: landscape)",
      ]);
      // The first run on a phone too short for full-size blocks.
      addVariant("compact", "@media (max-height: 740px) and (max-aspect-ratio: 9/10)");
      addVariant("short", "@media (min-width: 560px) and (max-height: 600px) and (orientation: landscape)");
    }),
  ],
};

export default config;
