# 🎄 Navidad 2026 — Condominio Lomas de la Luz

Aplicación web festiva para el **registro navideño de niños y niñas** del Condominio Lomas de la Luz, lista para desplegar en **GitHub y Vercel** con almacenamiento permanente en la nube.

---

## ✨ Características principales

1. **Pantalla Pública Mágica para Vecinos**:
   - Animación multicapa de **caída de nieve** (copos suaves + cristales de nieve detallados) y estrellas doradas titilantes.
   - Marco estilo bastón de caramelo, guirnalda de luces animadas, ilustraciones navideñas y selector táctil de **Torre 1 a Torre 7**.
   - Pantalla de confirmación festiva con explosión de confeti al inscribir a cada niño o niña.
2. **Mi Perfil Administrador (`navidad2026`)**:
   - Acceso desde el botón **"Mi Perfil (Admin)"** al pie de la página o entrando directamente a `https://tu-enlace.vercel.app/#admin`.
   - Clave por defecto: **`navidad2026`** (también configurable mediante la variable de entorno `ADMIN_PASSWORD` en Vercel).
   - Contadores interactivos en tiempo real por Torre (1 a 7), buscador instantáneo, edición y eliminación de registros.
3. **Descarga en Excel y PDF Navideño Elegante**:
   - **Descargar Excel (`.xlsx`)**: Genera un libro Excel con 2 hojas (*Niños Inscritos* y *Resumen por Torre*).
   - **🎄 PDF Navideño**: Genera un documento PDF vectorial elegante con paleta verde pino, rojo terciopelo y dorado metálico, árbol de Navidad, esferas colgantes, tarjetas de resumen por torre, tabla estilizada con casilla de control de entrega de regalos y marco dorado en todas las páginas.

---

## 📁 Estructura de archivos para subir a GitHub

```text
navidad-lomas-de-la-luz/
├── api/
│   └── registros.js   # API Serverless de Vercel (guarda los datos en la nube y valida clave admin)
├── index.html         # Aplicación completa (Vista Vecinos con nieve + Perfil Admin + Excel y PDF)
├── favicon.svg        # Ícono navideño para la pestaña del navegador
├── package.json       # Configuración Node.js y conector PostgreSQL para Vercel
├── vercel.json        # Configuración de rutas, funciones serverless y cabeceras en Vercel
├── .gitignore         # Archivos excluidos de Git
└── README.md          # Guía paso a paso de publicación
```

---

## 🚀 Paso a paso para subir a GitHub y publicar en Vercel

### Paso 1: Subir los archivos a GitHub
1. Entra a [github.com/new](https://github.com/new) y crea un repositorio nuevo (por ejemplo: `navidad-lomas-de-la-luz`).
2. En la pantalla siguiente haz clic en **"uploading an existing file"**.
3. Arrastra todos los archivos de esta carpeta:
   - Carpeta **`api/`** (con `registros.js` adentro)
   - `index.html`
   - `favicon.svg`
   - `package.json`
   - `vercel.json`
   - `.gitignore`
   - `README.md`
4. Haz clic en el botón verde **"Commit changes"**.

### Paso 2: Importar en Vercel
1. Entra a [vercel.com/new](https://vercel.com/new) con tu cuenta de GitHub.
2. Busca el repositorio `navidad-lomas-de-la-luz` y haz clic en **"Import"** → **"Deploy"**.

### Paso 3: Activar la Base de Datos en Vercel (Gratis, en 3 clics)
Para que los datos que ingresen los vecinos desde sus celulares se guarden en la nube y aparezcan automáticamente en tu perfil:
1. Dentro de tu proyecto en Vercel, entra en la pestaña superior **"Storage"**.
2. Haz clic en **"Create Database"** y elige **"Neon (Serverless Postgres)"** *(o también funciona con **Upstash Redis / KV**)*.
3. Pulsa **"Connect Project"** y luego ve a **Deployments → Redeploy** en el último despliegue.

¡Listo! Al entrar a **Mi Perfil (Admin)** con la clave **`navidad2026`**, verás la barra superior en color verde (**"Nube Activa"**), podrás copiar el enlace limpio para enviarlo por WhatsApp a los vecinos y descargar en cualquier momento el **Excel** o el **PDF Navideño**.
