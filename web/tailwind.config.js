/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: { DEFAULT: '#18263D', 50: '#F2F4F8', 100: '#E1E6EF', 200: '#BFC9DA', 300: '#8E9DB8', 400: '#5C6F92', 500: '#3A4C6D', 600: '#2A3A57', 700: '#1F2E48', 800: '#18263D', 900: '#0F1828' },
        gold: { DEFAULT: '#9B742C', 50: '#FBF7EF', 100: '#F4EAD5', 200: '#E8D3A8', 300: '#D6B472', 400: '#BF9446', 500: '#9B742C', 600: '#835F22', 700: '#6A4C1C', 800: '#523A16', 900: '#3B2A10' },
        paper: '#FAF9F6',
      },
      fontFamily: {
        serif: ['"Cormorant Garamond"', 'Georgia', 'serif'],
        sans: ['"Inter"', '"Hind Siliguri"', 'system-ui', 'sans-serif'],
      },
      boxShadow: { card: '0 1px 2px rgba(24,38,61,.06), 0 4px 16px rgba(24,38,61,.05)' },
    },
  },
  plugins: [],
};
