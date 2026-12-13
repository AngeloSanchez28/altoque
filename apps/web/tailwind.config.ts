import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        "cream-paper": "#F3F1EC",
        "sheet-white": "#FFFFFF",
        "surface-low": "#F8F7F4",
        "surface-container": "#ECEAE4",
        "pale-sage": "#C2CEC8",
        "sage-mist": "#AFC4BF",
        canopy: "#104336",
        "canopy-hover": "#0B3127",
        "on-canopy": "#FFFFFF",
        "canopy-muted": "#C4D9D2",
        "soft-canopy": "#E6F2EE",
        bark: "#101F1E",
        "slate-ink": "#535E5D",
        "muted-slate": "#798281",
      },
      fontFamily: {
        sans: ["var(--font-dm-sans)", "DM Sans", "system-ui", "sans-serif"],
      },
      borderRadius: {
        sm: "6px",
        DEFAULT: "8px",
        md: "8px",
        lg: "12px",
        full: "9999px",
      },
      transitionTimingFunction: {
        surface: "cubic-bezier(0.2, 0, 0, 1)",
      },
    },
  },
  plugins: [],
};

export default config;
