/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'system-ui', '-apple-system', 'sans-serif'],
        serif: ['"Instrument Serif"', 'Georgia', 'serif'],
      },
      colors: {
        cream: {
          50: '#FFFDF7',
          100: '#FFFBEB',
          200: '#FEF3C7',
          300: '#FDE68A',
        },
        ink: {
          900: '#1F1A11',
          700: '#473D2B',
          500: '#786B53',
          400: '#A3957B',
        },
      },
    },
  },
  plugins: [],
}
