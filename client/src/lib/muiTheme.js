import { createTheme } from '@mui/material/styles';
import { esES } from '@mui/x-data-grid/locales';

export const pixeleeMuiTheme = createTheme({
  palette: {
    mode: 'dark',
    primary: { main: '#b4ff1e', contrastText: '#101208' },
    background: { default: '#090b08', paper: '#11140f' },
    text: { primary: '#eef2e8', secondary: '#9ca594' },
    divider: 'rgba(190, 205, 177, 0.13)',
  },
  typography: {
    fontFamily: 'Inter, ui-sans-serif, system-ui, sans-serif',
    fontSize: 12,
    button: { textTransform: 'none', fontWeight: 600 },
  },
  shape: { borderRadius: 12 },
  components: {
    MuiDataGrid: {
      styleOverrides: {
        root: {
          border: 0,
          color: '#eef2e8',
          backgroundColor: '#10130f',
          '--DataGrid-rowBorderColor': 'rgba(190, 205, 177, 0.1)',
          '--DataGrid-containerBackground': '#151912',
          '--DataGrid-pinnedBackground': '#10130f',
          '--DataGrid-overlayHeight': '180px',
        },
        columnHeaders: {
          borderBottom: '1px solid rgba(190, 205, 177, 0.14)',
          backgroundColor: '#151912',
        },
        columnHeaderTitle: { fontWeight: 700, color: '#aeb7a2', fontSize: '0.7rem', letterSpacing: '0.06em', textTransform: 'uppercase' },
        cell: { borderColor: 'rgba(190, 205, 177, 0.08)', fontSize: '0.8rem' },
        row: {
          '&:hover': { backgroundColor: 'rgba(180, 255, 30, 0.055)' },
          '&.Mui-selected': { backgroundColor: 'rgba(180, 255, 30, 0.08)' },
          '&.Mui-selected:hover': { backgroundColor: 'rgba(180, 255, 30, 0.12)' },
        },
        footerContainer: { borderTop: '1px solid rgba(190, 205, 177, 0.12)' },
        toolbar: { minHeight: '52px !important', padding: '8px 12px', gap: 6, flexWrap: 'wrap' },
        menu: { '& .MuiPaper-root': { backgroundColor: '#171b14', border: '1px solid #30372b' } },
        panel: { '& .MuiPaper-root': { backgroundColor: '#171b14', border: '1px solid #30372b' } },
      },
    },
    MuiButton: { styleOverrides: { root: { borderRadius: 9 } } },
    MuiInputBase: { styleOverrides: { root: { fontSize: '0.8rem' } } },
  },
}, esES);
