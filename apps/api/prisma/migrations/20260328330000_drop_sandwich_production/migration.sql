-- Quita producción anticipada de sándwiches (solo recetas + venta al momento).

DELETE rp
FROM role_permissions rp
INNER JOIN permissions p ON p.id = rp.permission_id
WHERE p.code = 'sandwiches:produce';

DELETE upo
FROM user_permission_overrides upo
INNER JOIN permissions p ON p.id = upo.permission_id
WHERE p.code = 'sandwiches:produce';

DELETE FROM permissions WHERE code = 'sandwiches:produce';

DROP TABLE IF EXISTS sandwich_production_items;
DROP TABLE IF EXISTS sandwich_productions;
