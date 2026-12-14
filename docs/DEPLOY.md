# Manual de despliegue — Cabaña El Símbol & Vito

Guía paso a paso para poner el sistema en producción **desde cero**:

| Pieza | Servicio | Dirección final |
|-------|----------|-----------------|
| Web (React / PWA) | Vercel | `https://vitosimbol.site` |
| API (Express) | Railway | `https://api.vitosimbol.site` |
| Base de datos (MySQL) | Railway | interna, no es pública |
| Dominio y DNS | Hostinger | `vitosimbol.site` |
| Código | GitHub | repositorio privado |

Tiempo estimado: **1 a 2 horas** (la propagación del DNS puede tardar más).

> Los nombres de botones y menús de Vercel, Railway, Hostinger y GitHub cambian de vez en cuando. Si un
> nombre no coincide exactamente, busca el equivalente. Los **valores** (comandos, variables, registros DNS)
> sí son los que debes usar.

---

## 0. Cómo funciona (léelo una vez)

```text
Navegador ──► https://vitosimbol.site        (Vercel: archivos estáticos de la web)
     │
     └──────► https://api.vitosimbol.site    (Railway: API) ──► MySQL (Railway, red interna)
```

- La web y la API están en subdominios **del mismo sitio** (`vitosimbol.site`). Por eso las cookies de
  sesión (`HttpOnly`, `Secure`, `SameSite=Strict`) funcionan. **No uses dominios distintos** (por ejemplo
  `algo.vercel.app` para la web y `api.vitosimbol.site` para la API): el login no funcionaría.
- **Al arrancar, la API hace sola**, en este orden:
  1. `prisma migrate deploy` → crea/actualiza todas las tablas.
  2. Seed idempotente → carga marcas, roles, permisos, unidades, categorías base, medios de pago, caja
     principal y configuración por defecto.
  3. Crea el **primer administrador** si todavía no existe ninguno (con las variables `ADMIN_*`).
  4. Inicia el servidor.
- Por eso **no necesitas ejecutar scripts SQL ni comandos manuales** sobre la base. No uses los archivos
  de `scripts/database/` en producción.

### Costos a tener en cuenta (verifica los precios vigentes)

- **Hostinger:** el dominio (anual).
- **Railway:** no tiene plan gratuito permanente; hay un periodo de prueba con crédito y luego un plan de
  pago mensual con consumo incluido. API + MySQL pequeños suelen costar pocos dólares al mes.
- **Vercel:** el plan *Hobby* es gratuito pero sus términos lo limitan a **uso personal / no comercial**.
  Para un negocio, el plan *Pro* es el que corresponde.
- **GitHub:** repositorio privado gratuito.

---

## 1. Antes de empezar

Ten a mano:

- [ ] Una cuenta de **GitHub**.
- [ ] Una cuenta de **Railway** (puedes entrar con GitHub): https://railway.com
- [ ] Una cuenta de **Vercel** (entra con GitHub): https://vercel.com
- [ ] El dominio **`vitosimbol.site` comprado en Hostinger** (https://www.hostinger.com).
- [ ] **Git** instalado en tu PC (`git --version` debe responder).
- [ ] Definido el **usuario y contraseña del administrador** del sistema:
  - Usuario: 3 a 32 caracteres, sin espacios (ej.: `admin`).
  - Contraseña: **mínimo 8 caracteres, fuerte y única**. Guárdala en un gestor de contraseñas.

### 1.1 Verificar el proyecto en tu PC (recomendado)

Abre PowerShell en la carpeta del proyecto y ejecuta:

```powershell
pnpm install
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Todo debe terminar sin errores (`pnpm test` necesita tu MySQL local encendido).

---

## 2. Subir el código a GitHub

El proyecto ya tiene un repositorio git local con el primer commit. Si por alguna razón no lo tiene,
ejecuta en la carpeta del proyecto:

```powershell
git init -b main
git add .
git commit -m "Version inicial lista para produccion"
```

### 2.1 Crear el repositorio en GitHub

1. Entra a https://github.com/new
2. **Repository name:** `cabana-el-simbol`
3. Marca **Private**.
4. **No** marques "Add a README", ni `.gitignore`, ni licencia (el proyecto ya los trae).
5. Pulsa **Create repository**.

### 2.2 Subir el código

GitHub te muestra una dirección parecida a `https://github.com/<tu-usuario>/cabana-el-simbol.git`.
En PowerShell, dentro de la carpeta del proyecto:

```powershell
git remote add origin https://github.com/<tu-usuario>/cabana-el-simbol.git
git branch -M main
git push -u origin main
```

Si te pide iniciar sesión, usa tu cuenta de GitHub (se abre el navegador).

### 2.3 Comprobar que no se subieron secretos

En GitHub, abre el repositorio y confirma que **no existe** ningún archivo `.env` (solo `.env.example`).
El `.gitignore` ya los excluye. Si alguna vez ves un `.env` real en GitHub, cambia todas las contraseñas.

---

## 3. Railway: base de datos + API

### 3.1 Crear el proyecto y la base de datos

1. Entra a https://railway.com/new
2. Elige **Empty Project** (proyecto vacío). Nómbralo `cabana-el-simbol`.
3. Dentro del proyecto pulsa **+ New** (o **Create**) → **Database** → **Add MySQL**.
4. Espera a que el servicio quede en verde. **Anota el nombre del servicio** (normalmente `MySQL`):
   lo necesitas en el paso 3.3.

### 3.2 Crear el servicio de la API

1. En el mismo proyecto: **+ New** → **GitHub Repo**.
2. Autoriza a Railway a ver tus repositorios y elige `cabana-el-simbol`.
3. Railway empezará a construir automáticamente. **Es normal que falle la primera vez**: todavía faltan
   las variables. Continúa con el siguiente paso.
4. Abre el servicio recién creado → pestaña **Settings** y revisa:
   - **Root Directory:** déjalo **vacío** (la raíz del repositorio).
   - Railway lee solo el archivo `railway.toml` de la raíz: ahí ya están el comando de build, el de
     arranque (`pnpm --filter @cabana/api run start:prod`) y el healthcheck `/api/health`. No los cambies.

### 3.3 Variables de entorno de la API

Servicio de la API → pestaña **Variables** → **New Variable** (o **Raw Editor** para pegar todas juntas).

| Variable | Valor | Obligatoria |
|----------|-------|:-----------:|
| `NODE_ENV` | `production` | Sí |
| `DATABASE_URL` | `${{MySQL.MYSQL_URL}}` | Sí |
| `WEB_ORIGIN` | `https://vitosimbol.site,https://www.vitosimbol.site` | Sí |
| `SESSION_TTL_HOURS` | `12` | Sí |
| `BUSINESS_TIMEZONE` | `America/Argentina/Tucuman` | Sí |
| `BUSINESS_CURRENCY` | `ARS` | Sí |
| `ADMIN_NAME` | Nombre completo del administrador (ej.: `Juan Pérez`) | Sí (primer deploy) |
| `ADMIN_USERNAME` | Usuario del administrador (ej.: `admin`) | Sí (primer deploy) |
| `ADMIN_PASSWORD` | Contraseña fuerte (mínimo 8 caracteres) | Sí (primer deploy) |

Notas importantes:

- **`DATABASE_URL`:** escríbela tal cual, con `${{` y `}}`. Es una *referencia* a la variable del servicio
  de MySQL. **No pegues la URL real (`mysql://root:...`) dentro de las llaves**: Railway la interpreta como
  el nombre de una variable, no la encuentra y la deja vacía (error `DATABASE_URL resolved to an empty string`).
  Si tu servicio de base de datos no se llama `MySQL`, reemplaza esa palabra por su nombre exacto
  (Railway te sugiere las referencias disponibles al escribir `${{`).
- **`WEB_ORIGIN`:** debe coincidir **exactamente** con la dirección desde la que se abre la web: con
  `https://`, sin barra final. Si no vas a usar `www`, puedes dejar solo `https://vitosimbol.site`.
- **No definas `PORT`:** Railway lo inyecta solo.
- **No definas `API_PORT` ni `SESSION_SECRET`:** no se usan en producción.

### 3.4 Desplegar y revisar el arranque

1. Tras guardar las variables, Railway redespliega solo. Si no, en **Deployments** pulsa **Redeploy**.
2. Abre el despliegue → **Deploy Logs** (los registros de ejecución). Una base nueva muestra, en este
   orden:

```text
22 migrations found in prisma/migrations
Applying migration `20260328000000_init`
...
All migrations have been successfully applied.
Administrador inicial creado: <tu usuario>
Seed completado (marcas, roles, permisos, unidades, categorías, medios de pago, caja, settings).
API listening on http://0.0.0.0:<puerto>
CORS origins: https://vitosimbol.site, https://www.vitosimbol.site
```

3. El despliegue debe quedar en **Active / Success** (el healthcheck `/api/health` responde).

Si aparece `Sin administradores: definí ADMIN_NAME, ADMIN_USERNAME y ADMIN_PASSWORD...`, faltan esas tres
variables: agrégalas y redespliega. Ver también la sección de problemas frecuentes.

### 3.5 Dominio de la API

1. Servicio de la API → **Settings** → **Networking** → **Public Networking** → **Custom Domain**.
2. Escribe `api.vitosimbol.site`.
3. Si Railway pregunta por el **puerto**, elige el que detecta para el servicio (el mismo que aparece en
   los logs, el que inyecta `PORT`).
4. Railway te mostrará **uno o dos registros DNS** que debes crear en Hostinger:
   - Un **CNAME** `api` → un valor del tipo `xxxxxxxx.up.railway.app`.
   - Posiblemente un **TXT** (por ejemplo `_railway-verify.api`) con un valor largo para verificar el dominio.
   **Déjalos abiertos en una pestaña**: los copiarás en el paso 5.

---

## 4. Vercel: la web

### 4.1 Importar el proyecto

1. Entra a https://vercel.com/new e inicia sesión con GitHub.
2. En **Import Git Repository** elige `cabana-el-simbol` → **Import**.
3. En la pantalla de configuración:
   - **Framework Preset:** `Other`.
   - **Root Directory:** `./` (la raíz; no la cambies).
   - **Build Command / Install Command / Output Directory:** quedarán marcados como *Overridden* porque
     los define `vercel.json`. No los modifiques.
4. Abre **Environment Variables** y agrega:

| Nombre | Valor | Entornos |
|--------|-------|----------|
| `VITE_API_URL` | `https://api.vitosimbol.site/api` | Production |

   > Esta variable se **incorpora al compilar la web**. Si algún día la cambias, debes **redesplegar**
   > la web para que surta efecto.

5. Pulsa **Deploy**. Cuando termine, Vercel te da una dirección `*.vercel.app`. Sirve para ver que la web
   compila, **pero el login solo funcionará con el dominio propio** (paso 5).

### 4.2 Versión de Node

En el proyecto de Vercel: **Settings** → **General** → **Node.js Version** → elige **22.x** → **Save**.
(Si cambias algo aquí, haz un redeploy.)

### 4.3 Agregar los dominios

1. **Settings** → **Domains** → **Add**.
2. Agrega `vitosimbol.site`.
3. Agrega también `www.vitosimbol.site` y, cuando Vercel lo ofrezca, elige **Redirect to** `vitosimbol.site`
   (para que `www` redirija al dominio principal).
4. Vercel muestra qué registros DNS necesita (suele indicar un registro **A** para `@` y un **CNAME** para
   `www`). **Usa siempre los valores que Vercel te muestra**; normalmente son:

   | Tipo | Nombre | Valor |
   |------|--------|-------|
   | A | `@` | `76.76.21.21` |
   | CNAME | `www` | `cname.vercel-dns.com` |

---

## 5. Hostinger: registros DNS

1. Entra a https://hpanel.hostinger.com → **Dominios** → junto a `vitosimbol.site` pulsa **Administrar**.
2. Abre **DNS / Servidores de nombres** → **Registros DNS** (la zona DNS).
3. **Revisa los registros existentes.** Hostinger crea por defecto registros "de estacionamiento"
   (un `A` para `@`, un `CNAME` para `www`, a veces `AAAA`). **Elimina o edita** los que choquen con los
   nuevos para `@` y `www`; no puede haber dos registros distintos para el mismo nombre y tipo.
4. Crea estos registros (en "Nombre" escribe solo `@`, `www` o `api`, **sin** el dominio completo):

| Tipo | Nombre | Valor | TTL |
|------|--------|-------|-----|
| A | `@` | el valor que muestra Vercel (normalmente `76.76.21.21`) | 300 |
| CNAME | `www` | el valor que muestra Vercel (normalmente `cname.vercel-dns.com`) | 300 |
| CNAME | `api` | el valor que muestra Railway (`xxxx.up.railway.app`) | 300 |
| TXT | el nombre que indique Railway (ej.: `_railway-verify.api`) | el valor que indique Railway | 300 |

5. **Los nameservers de Hostinger deben seguir activos** (los que vienen por defecto, `ns1.dns-parking.com`
   y `ns2.dns-parking.com`). Si cambiaste los nameservers a otro proveedor, los registros se crean allí.

### 5.1 Esperar la propagación

Normalmente son entre 5 y 30 minutos; en casos raros hasta 24 horas. Para comprobarlo desde PowerShell:

```powershell
nslookup api.vitosimbol.site
nslookup vitosimbol.site
```

En Railway y Vercel el dominio pasa a verde (**Valid / Active**) cuando detectan los registros. El
certificado HTTPS (candado) se genera solo; puede tardar unos minutos más.

---

## 6. Verificación final (checklist)

Haz estas comprobaciones **en orden**. Si una falla, ve a *Problemas frecuentes*.

**API**

- [ ] Abre `https://api.vitosimbol.site/api/health` → debe mostrar `{"status":"ok", ...}`.
- [ ] Abre `https://api.vitosimbol.site/api/ready` → debe mostrar `"database":"up"`.

**Web**

- [ ] Abre `https://vitosimbol.site` → aparece la pantalla de inicio de sesión (con candado HTTPS).
- [ ] Abre `https://www.vitosimbol.site` → redirige a `https://vitosimbol.site`.
- [ ] Inicia sesión con el `ADMIN_USERNAME` / `ADMIN_PASSWORD` que definiste.
- [ ] Recarga la página: **la sesión se mantiene** (no vuelve al login).
- [ ] (Opcional) En las herramientas del navegador → *Application* → *Cookies* → `api.vitosimbol.site`:
      `cabana.sid` debe figurar como **HttpOnly** y **Secure**.

**Funcionamiento del negocio** (recorrido mínimo)

- [ ] **Configuración → Negocio:** carga los datos del comercio, moneda, teléfono, etc.
- [ ] **Configuración → Usuarios:** crea un usuario con rol **Empleado**.
- [ ] **Configuración → Permisos:** revisa la plantilla del rol Empleado y, si quieres, ajústala; abre un
      usuario y verifica que puedes darle o quitarle permisos puntuales.
- [ ] Inicia sesión con el empleado en otra ventana privada y comprueba que solo ve lo permitido.
- [ ] **Stock:** crea un producto y registra un ingreso.
- [ ] **Caja:** abre un turno; luego en **Ventas** registra una venta, cobra y genera el ticket y el aviso
      por WhatsApp.
- [ ] **Reportes:** abre el resumen y prueba **Exportar CSV**.
- [ ] Instala la web como **aplicación (PWA)** desde el navegador del celular o la PC.

---

## 7. Después del primer despliegue (obligatorio)

1. **Borra las variables `ADMIN_NAME`, `ADMIN_USERNAME` y `ADMIN_PASSWORD`** del servicio de la API en
   Railway (**Variables** → los tres puntos → **Delete**). Ya cumplieron su función. Si las dejas no pasa
   nada grave (el seed solo crea el admin si no existe ninguno), pero la contraseña quedaría guardada
   en texto plano en Railway sin necesidad.
2. Crea un **segundo administrador** (Configuración → Usuarios) por si pierdes el acceso al primero.
3. Cambia las contraseñas si en algún momento las compartiste por chat o correo
   (Configuración → Usuarios → restablecer contraseña; mínimo 8 caracteres).
4. Carga los datos reales del negocio: productos, proveedores, clientes y stock inicial.
5. Configura un **monitor externo** (por ejemplo UptimeRobot, gratuito) sobre
   `https://api.vitosimbol.site/api/health` para que te avise si la API se cae.
6. Haz tu **primer respaldo** de la base (sección 8.3).

---

## 8. Operación diaria

### 8.1 Publicar cambios en el sistema

1. Haz los cambios en tu PC y verifica: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`.
2. Súbelos:

```powershell
git add .
git commit -m "Descripcion del cambio"
git push
```

3. **Vercel** y **Railway** redespliegan solos al recibir el `push` a `main`.
4. Los usuarios con la web abierta verán un aviso de **actualización disponible** (PWA); al aceptarlo se
   recarga con la versión nueva.

### 8.2 Cambios en la base de datos

1. Modifica `apps/api/prisma/schema.prisma`.
2. Genera la migración en tu PC: `pnpm db:migrate` (te pide un nombre, ej.: `agrega_campo_x`).
3. Haz commit de la carpeta nueva dentro de `apps/api/prisma/migrations` y `push`.
4. Al reiniciar, la API aplica la migración sola en producción.

> **Antes de una migración que borre o cambie columnas con datos, haz un respaldo (8.3).**
> No edites migraciones ya subidas: crea siempre una nueva.

### 8.3 Respaldos de la base

- **Recomendado:** activa los respaldos del servicio MySQL en Railway si tu plan los incluye
  (servicio MySQL → **Backups**).
- **Respaldo manual con `mysqldump`:** en el servicio MySQL de Railway abre **Variables** y copia
  `MYSQL_PUBLIC_URL` (tiene usuario, contraseña, host y puerto públicos). Si no existe, habilita el
  *TCP Proxy* en **Settings → Networking**. Luego:

```powershell
& "C:\xampp\mysql\bin\mysqldump.exe" --single-transaction --routines -h <host> -P <puerto> -u root -p railway > respaldo-2026-12-04.sql
```

  Si el cliente de XAMPP (MariaDB) no logra autenticarse contra el MySQL de Railway, usa un cliente
  gráfico como **DBeaver** o **MySQL Workbench** (Exportar / Dump) con los mismos datos de conexión.
- Guarda los respaldos **fuera de tu PC** (nube, disco externo) y pruébalos restaurando en una base local.

### 8.4 Revisar el estado de la base de producción desde tu PC (opcional)

```powershell
$env:DATABASE_URL = "<valor de MYSQL_PUBLIC_URL>"
pnpm db:verify
Remove-Item Env:DATABASE_URL
```

Debe terminar con `Verificación completada correctamente.` Si dice que no hay administradores, define
`ADMIN_*` en Railway y redespliega, o ejecuta `pnpm create-admin` con esa misma `DATABASE_URL`.

### 8.5 Volver atrás (rollback)

- **Web:** Vercel → **Deployments** → elige un despliegue anterior → **Promote to Production**.
- **API:** Railway → **Deployments** → despliegue anterior → **Redeploy**.
- Las migraciones **no se deshacen** al volver a una versión anterior del código. Por eso se respalda
  antes de migraciones delicadas.

### 8.6 Cambiar de dominio

1. Railway: actualiza `WEB_ORIGIN` y el dominio personalizado de la API.
2. Vercel: actualiza `VITE_API_URL` y los dominios; **redespliega** la web.
3. Hostinger (o el proveedor nuevo): ajusta los registros DNS.

---

## 9. Problemas frecuentes

| Síntoma | Causa probable | Solución |
|---------|----------------|----------|
| El build de Railway falla con `tsc: not found` o similar | Se instalaron solo dependencias de producción | El `railway.toml` ya instala con `--prod=false`; confirma que no cambiaste el comando de build en Railway |
| `Invalid environment configuration` en los logs | Falta `DATABASE_URL` o `WEB_ORIGIN` mal escrito (en producción exige `https://`) | Revisa las variables; `WEB_ORIGIN` sin barra final y con `https://` |
| `Can't reach database server` / error `P1001` | `DATABASE_URL` mal referenciada | Debe ser `${{MySQL.MYSQL_URL}}` con el nombre real del servicio de la base |
| El despliegue queda en rojo por *healthcheck* | La API no arrancó | Mira **Deploy Logs**: casi siempre es una variable faltante o una migración fallida |
| Error `P3009` (migración fallida) | Una migración se aplicó a medias | Mientras la base **no tenga datos reales**: borra la base MySQL del proyecto, crea una nueva y redespliega. Con datos reales: restaura desde respaldo y consulta antes de tocar nada |
| Aparece `Sin administradores: ...` en los logs | Faltan `ADMIN_*` y la base no tiene ningún admin | Define las tres variables `ADMIN_*` y redespliega (luego bórralas) |
| Inicias sesión y vuelve al login | Las cookies no se guardan | Revisa que la web se abra en `https://vitosimbol.site` (no en `*.vercel.app`), que `VITE_API_URL` apunte a `https://api.vitosimbol.site/api` y que `WEB_ORIGIN` incluya exactamente ese origen |
| Error de **CORS** en la consola del navegador | `WEB_ORIGIN` no coincide con el origen real | Debe ser idéntico (con o sin `www`, `https`, sin `/` final). Corrige y redespliega la API |
| Error 403 al guardar tras mucho rato | Token CSRF caducado (otra pestaña o sesión vieja) | Recarga la página e inicia sesión de nuevo |
| La web muestra una versión vieja o pantalla en blanco tras publicar | Service Worker (PWA) con la versión anterior | Acepta el aviso de actualización; si persiste: herramientas del navegador → *Application* → *Service Workers* → *Unregister* y recarga con Ctrl+F5 |
| "Exportar CSV" falla | `VITE_API_URL` incorrecta | Corrige la variable en Vercel y **redespliega** la web |
| `api.vitosimbol.site` no abre | DNS sin propagar o dominio no verificado | Revisa los registros en Hostinger (CNAME y TXT de Railway) y espera; comprueba con `nslookup` |
| Vercel marca el dominio como "Invalid Configuration" | Registro `A`/`CNAME` incorrecto o duplicado | Elimina los registros por defecto de Hostinger que choquen y crea los que indica Vercel |
| El login funciona pero un empleado no ve un módulo | Falta un permiso | Configuración → Permisos (el empleado debe recargar la página para ver los cambios en el menú; la API los aplica al instante) |

---

## 10. Referencia de variables

### API (Railway)

| Variable | Descripción | Valor / ejemplo |
|----------|-------------|-----------------|
| `NODE_ENV` | Modo de ejecución | `production` |
| `DATABASE_URL` | Conexión MySQL | `${{MySQL.MYSQL_URL}}` |
| `WEB_ORIGIN` | Orígenes permitidos (CORS), separados por coma, con `https://` | `https://vitosimbol.site,https://www.vitosimbol.site` |
| `SESSION_TTL_HOURS` | Duración de la sesión (puede cambiarse luego en Configuración) | `12` |
| `LOGIN_MAX_ATTEMPTS` | Intentos de login permitidos por ventana (opcional) | `5` |
| `LOGIN_WINDOW_MINUTES` | Ventana del límite de intentos (opcional) | `15` |
| `BUSINESS_TIMEZONE` | Zona horaria del negocio | `America/Argentina/Tucuman` |
| `BUSINESS_CURRENCY` | Moneda | `ARS` |
| `ADMIN_NAME` / `ADMIN_USERNAME` / `ADMIN_PASSWORD` | Primer administrador (solo primer deploy; luego se borran) | — |
| `PORT` | Lo inyecta Railway. **No lo definas** | — |

### Web (Vercel)

| Variable | Descripción | Valor |
|----------|-------------|-------|
| `VITE_API_URL` | Dirección base de la API (se fija al compilar) | `https://api.vitosimbol.site/api` |

---

## 11. Resumen de comandos útiles

```powershell
# Verificar todo en local
pnpm install; pnpm lint; pnpm typecheck; pnpm test; pnpm build

# Base de datos local nueva (solo desarrollo)
pnpm db:setup
pnpm create-admin
pnpm db:verify

# Publicar cambios
git add .
git commit -m "Descripcion del cambio"
git push

# Comprobar DNS
nslookup api.vitosimbol.site
nslookup vitosimbol.site
```
