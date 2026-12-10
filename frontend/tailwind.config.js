/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        navy: {
          950: "#060913",
          900: "#0b1120",
          800: "#111a2e",
          700: "#1a2540",
        },
      },
    },
  },
  plugins: [],
};
