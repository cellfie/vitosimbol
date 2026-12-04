export const ROLE_CODES = {
  ADMIN: "ADMIN",
  EMPLOYEE: "EMPLOYEE",
} as const;

export type RoleCode = (typeof ROLE_CODES)[keyof typeof ROLE_CODES];

/** Roles cuyos permisos se pueden personalizar desde Configuración → Permisos. */
export const EDITABLE_ROLE_CODES = [ROLE_CODES.EMPLOYEE] as const;

export const PERMISSION_ACTIONS = [
  "view",
  "create",
  "edit",
  "delete",
  "authorize",
  "export",
  "void",
  "sensitive",
  "discount",
] as const;

export type PermissionAction = (typeof PERMISSION_ACTIONS)[number];

/**
 * Nivel de riesgo para mostrar advertencias en la UI.
 * - normal: operación cotidiana.
 * - high: afecta dinero, stock o datos del negocio.
 * - critical: datos sensibles o configuración global.
 */
export type PermissionRisk = "normal" | "high" | "critical";

export type PermissionDefinition = {
  code: string;
  module: string;
  action: PermissionAction;
  /** Descripción corta, orientada a quien administra (aparece en la matriz). */
  description: string;
  risk?: PermissionRisk;
  /** Permisos que deben estar activos para que éste tenga sentido (se aplican en cascada). */
  requires?: readonly string[];
  /** Reservado a administradores: nunca se puede conceder a un empleado. */
  adminOnly?: boolean;
  /** Imprescindible para que el sistema funcione: siempre activo para todos los usuarios. */
  essential?: boolean;
};

export type PermissionModuleDefinition = {
  code: string;
  label: string;
  description: string;
};

/** Módulos del catálogo, en el orden en que se muestran en Configuración → Permisos. */
export const PERMISSION_MODULES: readonly PermissionModuleDefinition[] = [
  { code: "pos", label: "Ventas (POS)", description: "Punto de venta, cobros y pedidos" },
  { code: "cash", label: "Caja", description: "Turnos, movimientos y arqueos" },
  { code: "customers", label: "Clientes", description: "Fichas y cuenta corriente" },
  { code: "products", label: "Productos", description: "Catálogo, precios y categorías" },
  { code: "inventory", label: "Inventario", description: "Entradas, ajustes y mermas" },
  { code: "sandwiches", label: "Sándwiches", description: "Recetas y precios" },
  { code: "suppliers", label: "Proveedores", description: "Alta, edición y pagos" },
  { code: "purchases", label: "Compras", description: "Registro y recepción de compras" },
  { code: "reports", label: "Reportes", description: "Reportes, movimientos y exportes" },
  { code: "settings", label: "Configuración", description: "Parámetros del negocio" },
  { code: "audit", label: "Auditoría", description: "Registro de actividad" },
  { code: "users", label: "Usuarios y permisos", description: "Cuentas, roles y permisos" },
  { code: "brands", label: "Marcas", description: "Marcas del negocio" },
] as const;

/** Catálogo de permisos del sistema (fuente compartida frontend/backend). */
export const PERMISSION_CATALOG: readonly PermissionDefinition[] = [
  // Ventas
  {
    code: "pos:view",
    module: "pos",
    action: "view",
    description: "Entrar al POS, ver el catálogo, el historial y los pedidos",
  },
  {
    code: "pos:create",
    module: "pos",
    action: "create",
    description: "Registrar ventas y pedidos, cobrar y cambiar el estado de entrega",
    risk: "high",
    requires: ["pos:view", "products:view"],
  },
  {
    code: "pos:discount",
    module: "pos",
    action: "discount",
    description: "Aplicar descuentos o intereses en el carrito",
    risk: "high",
    requires: ["pos:create"],
  },
  {
    code: "pos:void",
    module: "pos",
    action: "void",
    description: "Anular ventas ya registradas",
    risk: "high",
    requires: ["pos:view"],
  },

  // Caja
  { code: "cash:view", module: "cash", action: "view", description: "Ver turnos y movimientos de caja" },
  {
    code: "cash:create",
    module: "cash",
    action: "create",
    description: "Abrir y cerrar caja, registrar ingresos, gastos y arqueos",
    risk: "high",
    requires: ["cash:view"],
  },
  {
    code: "cash:authorize",
    module: "cash",
    action: "authorize",
    description: "Registrar retiros de dinero de la caja",
    risk: "critical",
    requires: ["cash:create"],
  },

  // Clientes
  { code: "customers:view", module: "customers", action: "view", description: "Ver clientes y su cuenta corriente" },
  {
    code: "customers:create",
    module: "customers",
    action: "create",
    description: "Dar de alta clientes",
    requires: ["customers:view"],
  },
  {
    code: "customers:edit",
    module: "customers",
    action: "edit",
    description: "Editar clientes, registrar cobros y ajustes de cuenta corriente",
    risk: "high",
    requires: ["customers:view"],
  },

  // Productos
  { code: "products:view", module: "products", action: "view", description: "Ver productos, categorías y unidades" },
  {
    code: "products:create",
    module: "products",
    action: "create",
    description: "Crear productos y categorías",
    risk: "high",
    requires: ["products:view"],
  },
  {
    code: "products:edit",
    module: "products",
    action: "edit",
    description: "Editar productos, precios y categorías",
    risk: "high",
    requires: ["products:view"],
  },
  {
    code: "products:sensitive",
    module: "products",
    action: "sensitive",
    description: "Ver costos y márgenes de ganancia",
    risk: "critical",
    requires: ["products:view"],
  },

  // Inventario
  { code: "inventory:view", module: "inventory", action: "view", description: "Ver stock, lotes y movimientos" },
  {
    code: "inventory:create",
    module: "inventory",
    action: "create",
    description: "Registrar entradas de stock y vencimientos",
    risk: "high",
    requires: ["inventory:view", "products:view"],
  },
  {
    code: "inventory:authorize",
    module: "inventory",
    action: "authorize",
    description: "Ajustes, mermas y ventas con stock negativo",
    risk: "critical",
    requires: ["inventory:create"],
  },

  // Sándwiches
  { code: "sandwiches:view", module: "sandwiches", action: "view", description: "Ver recetas de sándwiches" },
  {
    code: "sandwiches:create",
    module: "sandwiches",
    action: "create",
    description: "Crear recetas de sándwiches",
    requires: ["sandwiches:view", "products:view"],
  },
  {
    code: "sandwiches:edit",
    module: "sandwiches",
    action: "edit",
    description: "Editar y eliminar recetas y precios de sándwiches",
    risk: "high",
    requires: ["sandwiches:view", "products:view"],
  },

  // Proveedores
  { code: "suppliers:view", module: "suppliers", action: "view", description: "Ver proveedores y su cuenta" },
  {
    code: "suppliers:create",
    module: "suppliers",
    action: "create",
    description: "Dar de alta proveedores",
    requires: ["suppliers:view"],
  },
  {
    code: "suppliers:edit",
    module: "suppliers",
    action: "edit",
    description: "Editar proveedores y registrar pagos",
    risk: "high",
    requires: ["suppliers:view"],
  },

  // Compras
  { code: "purchases:view", module: "purchases", action: "view", description: "Ver compras" },
  {
    code: "purchases:create",
    module: "purchases",
    action: "create",
    description: "Registrar compras",
    risk: "high",
    requires: ["purchases:view", "suppliers:view", "products:view"],
  },
  {
    code: "purchases:authorize",
    module: "purchases",
    action: "authorize",
    description: "Recibir o anular compras",
    risk: "critical",
    requires: ["purchases:view"],
  },

  // Reportes
  { code: "reports:view", module: "reports", action: "view", description: "Ver reportes y movimientos" },
  {
    code: "reports:export",
    module: "reports",
    action: "export",
    description: "Descargar reportes en CSV",
    requires: ["reports:view"],
  },
  {
    code: "reports:sensitive",
    module: "reports",
    action: "sensitive",
    description: "Ver ganancias, costos y márgenes",
    risk: "critical",
    requires: ["reports:view"],
  },

  // Configuración
  { code: "settings:view", module: "settings", action: "view", description: "Ver la configuración del negocio" },
  {
    code: "settings:edit",
    module: "settings",
    action: "edit",
    description: "Modificar la configuración del negocio",
    risk: "critical",
    requires: ["settings:view"],
  },

  // Auditoría
  {
    code: "audit:view",
    module: "audit",
    action: "view",
    description: "Ver el registro de auditoría",
    risk: "critical",
  },

  // Usuarios (reservado a administradores)
  {
    code: "users:view",
    module: "users",
    action: "view",
    description: "Ver usuarios",
    risk: "critical",
    adminOnly: true,
  },
  {
    code: "users:create",
    module: "users",
    action: "create",
    description: "Crear usuarios",
    risk: "critical",
    adminOnly: true,
    requires: ["users:view"],
  },
  {
    code: "users:edit",
    module: "users",
    action: "edit",
    description: "Editar usuarios y restablecer contraseñas",
    risk: "critical",
    adminOnly: true,
    requires: ["users:view"],
  },
  {
    code: "users:authorize",
    module: "users",
    action: "authorize",
    description: "Administrar roles y permisos",
    risk: "critical",
    adminOnly: true,
    requires: ["users:view"],
  },

  // Marcas
  {
    code: "brands:view",
    module: "brands",
    action: "view",
    description: "Ver marcas (necesario para filtrar catálogos)",
    essential: true,
  },
] as const;

/** Permisos que trae el rol Empleado de fábrica. */
export const EMPLOYEE_DEFAULT_PERMISSIONS = [
  "brands:view",
  "pos:view",
  "pos:create",
  "pos:discount",
  "products:view",
  "inventory:view",
  "inventory:create",
  "sandwiches:view",
  "cash:view",
  "cash:create",
  "customers:view",
  "customers:create",
  "customers:edit",
  "suppliers:view",
  "purchases:view",
  "reports:view",
] as const;

const PERMISSION_BY_CODE = new Map(PERMISSION_CATALOG.map((p) => [p.code, p]));

export function isPermissionCode(value: string): boolean {
  return PERMISSION_BY_CODE.has(value);
}

export function getPermissionDefinition(code: string): PermissionDefinition | undefined {
  return PERMISSION_BY_CODE.get(code);
}

/** Códigos que ningún empleado puede recibir. */
export const ADMIN_ONLY_PERMISSIONS: readonly string[] = PERMISSION_CATALOG.filter(
  (p) => p.adminOnly,
).map((p) => p.code);

/** Códigos siempre activos. */
export const ESSENTIAL_PERMISSIONS: readonly string[] = PERMISSION_CATALOG.filter(
  (p) => p.essential,
).map((p) => p.code);

export const ALL_PERMISSION_CODES: readonly string[] = PERMISSION_CATALOG.map((p) => p.code);

/** Todos los permisos que dependen (directa o indirectamente) de `code`. */
export function getPermissionDependents(code: string): string[] {
  const result = new Set<string>();
  const queue = [code];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const p of PERMISSION_CATALOG) {
      if (p.requires?.includes(current) && !result.has(p.code)) {
        result.add(p.code);
        queue.push(p.code);
      }
    }
  }
  return [...result];
}

/** Todos los permisos que `code` necesita (directa o indirectamente). */
export function getPermissionRequirements(code: string): string[] {
  const result = new Set<string>();
  const queue = [code];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const req of PERMISSION_BY_CODE.get(current)?.requires ?? []) {
      if (!result.has(req)) {
        result.add(req);
        queue.push(req);
      }
    }
  }
  return [...result];
}

/**
 * Normaliza un conjunto de permisos de un rol no administrador:
 * - descarta códigos desconocidos y los reservados a administradores,
 * - agrega los esenciales,
 * - elimina los que no cumplen sus dependencias (criterio restrictivo).
 */
export function normalizeEmployeePermissions(codes: Iterable<string>): string[] {
  const set = new Set<string>();
  for (const code of codes) {
    const def = PERMISSION_BY_CODE.get(code);
    if (def && !def.adminOnly) set.add(code);
  }
  for (const code of ESSENTIAL_PERMISSIONS) set.add(code);

  let changed = true;
  while (changed) {
    changed = false;
    for (const code of [...set]) {
      const def = PERMISSION_BY_CODE.get(code);
      if (def?.essential) continue;
      if (def?.requires?.some((req) => !set.has(req))) {
        set.delete(code);
        changed = true;
      }
    }
  }
  return [...set].sort();
}
