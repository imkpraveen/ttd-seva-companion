import { createTheme } from '@mui/material/styles';

export function createM3Theme(mode: 'light' | 'dark') {
  const isDark = mode === 'dark';

  return createTheme({
    palette: {
      mode,
      primary: {
        main: isDark ? '#E8A6B2' : '#6D1D2B',
        light: isDark ? '#8C2F3E' : '#F8DCE0',
        dark: isDark ? '#F5C6CE' : '#4A111C',
        contrastText: isDark ? '#2B0810' : '#FFFFFF',
      },
      secondary: {
        main: isDark ? '#E4C468' : '#9C7818',
        light: isDark ? '#5C450A' : '#F7EBC6',
        dark: isDark ? '#F7EBC6' : '#6B510C',
        contrastText: isDark ? '#241A02' : '#FFFFFF',
      },
      background: {
        default: isDark ? '#161213' : '#FCF8F2',
        paper: isDark ? '#201A1B' : '#FFFFFF',
      },
      success: {
        main: isDark ? '#7DD89D' : '#1B6E3D',
        light: isDark ? '#154428' : '#D3F4DF',
      },
      warning: {
        main: isDark ? '#F2B86B' : '#A65608',
        light: isDark ? '#4F2A05' : '#FFE7C9',
      },
      error: {
        main: isDark ? '#F2B8B5' : '#B3261E',
        light: isDark ? '#5C1310' : '#F9DEDC',
      },
      text: {
        primary: isDark ? '#F5ECEE' : '#1E1618',
        secondary: isDark ? '#C9B9BC' : '#5B4C4F',
      },
    },
    shape: {
      borderRadius: 16,
    },
    typography: {
      fontFamily: '"Inter", "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif',
      h4: {
        fontFamily: '"Plus Jakarta Sans", "Inter", sans-serif',
        fontWeight: 700,
        letterSpacing: '-0.02em',
      },
      h5: {
        fontFamily: '"Plus Jakarta Sans", "Inter", sans-serif',
        fontWeight: 700,
        letterSpacing: '-0.01em',
      },
      h6: {
        fontFamily: '"Plus Jakarta Sans", "Inter", sans-serif',
        fontWeight: 600,
      },
      button: {
        textTransform: 'none',
        fontWeight: 600,
      },
    },
    components: {
      MuiButton: {
        styleOverrides: {
          root: {
            borderRadius: 999,
            paddingLeft: 18,
            paddingRight: 18,
          },
        },
      },
      MuiCard: {
        styleOverrides: {
          root: {
            borderRadius: 20,
            boxShadow: isDark
              ? '0 2px 10px rgba(0, 0, 0, 0.35)'
              : '0 1px 3px rgba(30, 22, 24, 0.05), 0 4px 16px rgba(30, 22, 24, 0.03)',
            border: isDark ? '1px solid #352B2D' : '1px solid #ECE2D6',
          },
        },
      },
      MuiChip: {
        styleOverrides: {
          root: {
            borderRadius: 10,
            fontWeight: 600,
          },
        },
      },
    },
  });
}

export const m3Theme = createM3Theme('light');
