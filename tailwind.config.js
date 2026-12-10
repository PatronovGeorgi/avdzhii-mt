/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        forest: {
          50: '#f2f7f2',
          100: '#e0ecdf',
          200: '#c2d9c1',
          300: '#97bd97',
          400: '#6a9b6e',
          500: '#4a7d51',
          600: '#376340',
          700: '#2d4f35',
          800: '#263f2c',
          900: '#1e3325',
          950: '#121f17',
        },
        cream: {
          50: '#fbfaf5',
          100: '#f4f2ec',
          200: '#e8e3d5',
        },
        moss: {
          500: '#6b7f3e',
          600: '#566631',
        },
        amber: {
          DEFAULT: '#d99a2b',
          dark: '#a97414',
        },
      },
      fontFamily: {
        display: ['"Noto Serif Display"', 'Georgia', 'serif'],
        sans: ['"Inter"', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
