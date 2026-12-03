import { useEffect, useMemo, useState } from 'react';
import { DataGrid } from '@mui/x-data-grid';
import { esES } from '@mui/x-data-grid/locales';
import { ThemeProvider } from '@mui/material/styles';
import { pixeleeMuiTheme } from '../lib/muiTheme';

/** Shared, responsive MUI X Community table used by all dashboard modules. */
export default function DataTable({
  rows = [], columns = [], loading = false, rowCount,
  paginationModel: controlledPaginationModel,
  onPaginationModelChange,
  paginationMode = 'client',
  pageSizeOptions = [10, 25, 50, 100],
  checkboxSelection = true,
  getRowId = (row) => row.id ?? row.filename ?? row.key,
  quickFilterValue,
  onQuickFilterChange,
  height,
  emptyMessage = 'No hay filas para mostrar.',
  className = '',
  ...gridProps
}) {
  const [localPaginationModel, setLocalPaginationModel] = useState({ page: 0, pageSize: 25 });
  const [filterModel, setFilterModel] = useState({ items: [], quickFilterValues: quickFilterValue ? [quickFilterValue] : [] });
  const paginationModel = controlledPaginationModel || localPaginationModel;
  const computedHeight = height || 'clamp(390px, 62vh, 680px)';
  const localeText = useMemo(() => ({
    ...esES.components.MuiDataGrid.defaultProps.localeText,
    noRowsLabel: emptyMessage,
    noResultsOverlayLabel: 'No se encontraron resultados.',
    toolbarQuickFilterPlaceholder: 'Busca por nombre o cualquier dato…',
    toolbarQuickFilterLabel: 'Buscar',
    toolbarColumns: 'Columnas',
    toolbarFilters: 'Filtros',
    toolbarFiltersLabel: 'Abrir filtros para elegir qué mostrar',
    toolbarExport: 'Exportar',
    toolbarExportCSV: 'Descargar CSV',
    filterPanelAddFilter: 'Agregar condición',
    filterPanelRemoveAll: 'Limpiar filtros',
    filterPanelLogicOperator: 'Combinar condiciones',
    filterPanelOperator: 'Condición',
    filterPanelColumn: 'Filtrar por columna',
    filterPanelInputLabel: 'Valor para buscar',
    filterPanelInputPlaceholder: 'Escribe o selecciona un valor',
    filterOperatorContains: 'contiene',
    filterOperatorDoesNotContain: 'no contiene',
    filterOperatorEquals: 'es igual a',
    filterOperatorDoesNotEqual: 'es diferente de',
    filterOperatorStartsWith: 'comienza con',
    filterOperatorEndsWith: 'termina con',
    filterOperatorIs: 'es',
    filterOperatorNot: 'no es',
    filterOperatorIsEmpty: 'está vacío',
    filterOperatorIsNotEmpty: 'no está vacío',
    filterOperatorIsAnyOf: 'es uno de',
    columnMenuLabel: 'Opciones de columna',
    columnMenuFilter: 'Filtrar esta columna',
    columnMenuHideColumn: 'Ocultar columna',
    columnMenuSortAsc: 'Ordenar de menor a mayor',
    columnMenuSortDesc: 'Ordenar de mayor a menor',
    columnMenuUnsort: 'Quitar orden',
    columnsManagementSearchTitle: 'Buscar columna',
    columnsManagementNoColumns: 'No hay columnas para mostrar',
    footerRowSelected: (count) => `${count.toLocaleString('es-CO')} fila(s) seleccionada(s)`,
  }), [emptyMessage]);

  useEffect(() => {
    const nextQuickFilter = quickFilterValue ? [quickFilterValue] : [];
    setFilterModel((current) => (JSON.stringify(current.quickFilterValues || []) === JSON.stringify(nextQuickFilter)
      ? current
      : { ...current, quickFilterValues: nextQuickFilter }));
  }, [quickFilterValue]);

  const handlePagination = (model) => {
    if (controlledPaginationModel) onPaginationModelChange?.(model);
    else setLocalPaginationModel(model);
  };
  const handleFilter = (model) => {
    setFilterModel(model);
    const value = (model.quickFilterValues || []).join(' ');
    if (value !== quickFilterValue) onQuickFilterChange?.(value);
  };

  return (
    <ThemeProvider theme={pixeleeMuiTheme}>
      <div className={`pixelee-data-grid min-w-0 overflow-hidden rounded-2xl border border-[#b4ff1e]/10 bg-[#10130f] shadow-[0_18px_50px_rgba(0,0,0,.18)] ${className}`} style={{ height: computedHeight }}>
        <DataGrid
          rows={rows}
          columns={columns}
          getRowId={getRowId}
          loading={loading}
          rowCount={paginationMode === 'server' ? (rowCount ?? rows.length) : undefined}
          pagination
          paginationMode={paginationMode}
          paginationModel={paginationModel}
          onPaginationModelChange={handlePagination}
          pageSizeOptions={pageSizeOptions}
          checkboxSelection={checkboxSelection}
          disableRowSelectionOnClick
          showToolbar
          filterModel={filterModel}
          onFilterModelChange={handleFilter}
          localeText={localeText}
          columnBufferPx={250}
          rowBufferPx={100}
          initialState={{
            pagination: { paginationModel: { pageSize: 25, page: 0 } },
            columns: { columnVisibilityModel: {} },
          }}
          slotProps={{
            toolbar: {
              quickFilterProps: { debounceMs: 300 },
            },
          }}
          sx={{
            border: 0,
            '& .MuiDataGrid-columnHeader:focus, & .MuiDataGrid-cell:focus': { outline: 'none' },
            '& .MuiDataGrid-columnHeader:focus-within, & .MuiDataGrid-cell:focus-within': { outline: '2px solid rgba(180,255,30,.45)', outlineOffset: '-2px' },
            '& .MuiDataGrid-toolbarContainer .MuiButtonBase-root': { color: '#c3ff68', minWidth: 36 },
            '& .MuiDataGrid-toolbarContainer .MuiButtonBase-root:hover': { backgroundColor: 'rgba(180,255,30,.09)' },
            '& .MuiDataGrid-menuIconButton, & .MuiDataGrid-sortIcon': { color: '#b4ff1e' },
            '& .MuiDataGrid-overlayWrapper': { minHeight: 180 },
            '& .MuiDataGrid-footerContainer': { minHeight: 52 },
            '& .MuiTablePagination-root': { color: '#aeb7a2' },
            '& .MuiCheckbox-root': { color: '#7c866f' },
            '& .MuiCheckbox-root.Mui-checked': { color: '#b4ff1e' },
            '& .MuiDataGrid-virtualScroller': { overflowX: 'auto' },
            '@media (max-width: 640px)': {
              '& .MuiDataGrid-toolbarContainer': { justifyContent: 'flex-start', padding: '6px 8px' },
              '& .MuiDataGrid-columnHeaderTitle': { fontSize: '0.62rem' },
              '& .MuiDataGrid-cell': { paddingLeft: '8px', paddingRight: '8px' },
              '& .MuiTablePagination-toolbar': { paddingLeft: 1, paddingRight: 1 },
            },
          }}
          {...gridProps}
        />
      </div>
    </ThemeProvider>
  );
}
