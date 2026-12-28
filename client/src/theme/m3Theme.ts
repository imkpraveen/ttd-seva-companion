import { createTheme } from '@mui/material/styles';

export const m3Theme = createTheme({
  palette: {
    mode: 'light',
    primary: {
      main: '#9A4D00',
      light: '#FFDCBE',
      dark: '#5E2D00',
      contrastText: '#FFFFFF',
    },
    secondary: {
      main: '#52437B',
      light: '#E9DDFF',
      dark: '#382B5E',
      contrastText: '#FFFFFF',
    },
    background: {
      default: '#FCF8F5',
      paper: '#FFFFFF',
    },
    success: {
      main: '#1B6E3D',
      light: '#D3F4DF',
    },
    warning: {
      main: '#B25E09',
      light: '#FFE7C9',
    },
    error: {
      main: '#B3261E',
      light: '#F9DEDC',
    },
    text: {
      primary: '#1F1B16',
      secondary: '#52473D',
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
          paddingLeft: 20,
          paddingRight: 20,
        },
      },
    },
    MuiCard: {
      styleOverrides: {
        root: {
          borderRadius: 20,
          boxShadow: '0 1px 3px rgba(31, 27, 22, 0.06), 0 4px 16px rgba(31, 27, 22, 0.04)',
          border: '1px solid #EFE7DF',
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
