import test from 'node:test';
import assert from 'node:assert/strict';
import { can, PERMISSIONS, ROLE_LABELS, permissionsFor, requirePermission } from '../src/middleware/auth.js';

test('cada permiso de API rechaza con 403 a todos los perfiles sin acceso', () => {
  const permissions = [...new Set(Object.values(PERMISSIONS).flat().filter((permission) => permission !== '*'))];
  for (const role of Object.keys(PERMISSIONS)) {
    for (const permission of permissions) {
      const req = { user: { role }, perms: permissionsFor(role) };
      let nextError;
      requirePermission(permission)(req, {}, (error) => { nextError = error; });
      if (can(role, permission)) assert.equal(nextError, undefined, `${role} debe pasar ${permission}`);
      else assert.equal(nextError?.status, 403, `${role} debe recibir 403 para ${permission}`);
    }
  }
});

test('gerencia general conserva acceso global y Dirección tiene etiqueta y permisos propios', () => {
  assert.equal(ROLE_LABELS.gerencia, 'Gerencia general');
  assert.equal(ROLE_LABELS.direccion, 'Dirección');
  assert.equal(can('gerencia', 'users.manage'), true);
  assert.equal(can('direccion', 'users.manage'), false);
  assert.equal(can('direccion', 'management.manage'), true);
});
