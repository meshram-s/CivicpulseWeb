/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        primary: {
          DEFAULT: '#1D4ED8',
          dark: '#1E3A8A',
          light: '#DBEAFE',
        },
        accent: '#0EA5E9',
        success: '#16A34A',
        warning: '#F59E0B',
        danger: '#DC2626',
        surface: '#FFFFFF',
        bg: '#F8FAFC',
        severity: {
          critical: '#DC2626',
          high: '#EA580C',
          medium: '#CA8A04',
          low: '#2563EB',
        },
        sla: {
          track: '#16A34A',
          risk: '#F59E0B',
          breached: '#DC2626',
          paused: '#64748B',
          done: '#0F766E',
        },
        cat: {
          roads: '#7C3AED',
          sanitation: '#059669',
          electrical: '#D97706',
          water: '#0284C7',
        },
      },
      fontFamily: {
        sans: ['Inter', '"Noto Sans Devanagari"', 'system-ui', 'sans-serif'],
      },
      borderRadius: {
        control: '8px',
        card: '12px',
      },
      boxShadow: {
        card: '0 1px 3px rgba(0,0,0,0.08)',
      },
    },
  },
  plugins: [],
};
