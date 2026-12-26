/**
 * Light internationalisation: the English text is the key, Spanish is looked up, and anything without a translation falls back to the English
 * text. Covers navigation, sign-in and the account screens; the rest of the app stays in English until it is added to ES.
 * A test fails if any t("...") call in the source has no Spanish entry, so a translated screen can never silently regress.
 */

export const LOCALES = [{ id: "en", label: "English" }, { id: "es", label: "Español" }] as const;
export type Locale = (typeof LOCALES)[number]["id"];
export const LOCALE_KEY = "bhl-locale";

export const isLocale = (value: unknown): value is Locale => LOCALES.some((l) => l.id === value);

/** A saved choice wins; otherwise the browser's language; otherwise English. */
export function detectLocale(saved: string | null | undefined, browserLanguage: string | null | undefined): Locale {
  if (isLocale(saved)) return saved;
  return (browserLanguage ?? "").toLowerCase().startsWith("es") ? "es" : "en";
}

const interpolate = (text: string, vars?: Record<string, string | number>) =>
  vars ? text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole)) : text;

export function translate(locale: Locale, text: string, vars?: Record<string, string | number>): string {
  const translated = locale === "es" ? ES[text] : undefined;
  return interpolate(translated ?? text, vars);
}

export const ES: Readonly<Record<string, string>> = {
  // Navigation
  "Workspace": "Espacio de trabajo", "Your fleet": "Tu flota", "About the project": "Sobre el proyecto",
  "Overview": "Resumen", "Live simulator": "Simulador en vivo", "Route studio": "Estudio de rutas", "Feasibility planner": "Planificador de viabilidad",
  "ROI calculator": "Calculadora de ROI", "Problem validation": "Validación del problema", "Help center": "Centro de ayuda",
  "Fleet DNA": "ADN de flota", "Return trips": "Viajes de regreso", "Schedules": "Programaciones", "Deliveries": "Entregas", "Run sheet": "Hoja de ruta",
  "My loops": "Mis circuitos", "Operations": "Operaciones", "Savings ledger": "Libro de ahorros", "Analytics": "Analíticas", "Statements": "Estados de cuenta",
  "Notifications": "Notificaciones", "Privacy & data": "Privacidad y datos", "Developers": "Desarrolladores",
  "For judges": "Para el jurado", "Case study": "Caso de estudio", "Under the hood": "Bajo el capó", "Reliability": "Fiabilidad",
  "Live": "En vivo", "New": "Nuevo", "Back to site": "Volver al sitio", "Collapse": "Contraer", "Guest": "Invitado", "Sign in": "Iniciar sesión", "Sign out": "Cerrar sesión",
  "Language": "Idioma", "Open menu": "Abrir menú", "Account menu": "Menú de la cuenta",

  // Page titles and descriptions
  "Describe your vehicle and driver language. It decides which cargo your van can carry safely and which language handling notes arrive in.":
    "Describe tu vehículo y el idioma del conductor. Decide qué carga puede llevar tu furgoneta con seguridad y en qué idioma llegan las notas de manejo.",
  "Trace the road your van drives home empty. Neighbours' deliveries along it become your extra revenue.":
    "Traza el camino que tu furgoneta recorre vacía de regreso. Las entregas de tus vecinos a lo largo de él se convierten en ingresos extra.",
  "Post something that needs to move. Exact pickup and drop-off stay private until a driver and you both accept.":
    "Publica algo que necesite moverse. La recogida y la entrega exactas siguen siendo privadas hasta que tú y un conductor aceptéis.",
  "Find safe matches, run the blind handshake, and log crate photos as proof of condition.":
    "Encuentra coincidencias seguras, haz el acuerdo a ciegas y registra fotos de las cajas como prueba de su estado.",
  "Your accepted pickups and drop-offs in route order, with one GPS share for the whole trip. Works best on your phone, in the van.":
    "Tus recogidas y entregas aceptadas en orden de ruta, con una sola ubicación GPS para todo el viaje. Funciona mejor en tu teléfono, en la furgoneta.",
  "Every closed loop credits both businesses. Rows are written only by the database, never by the browser.":
    "Cada circuito cerrado abona a ambos negocios. Las filas las escribe solo la base de datos, nunca el navegador.",
  "Get told by email or browser notification the moment a trip is matched, accepted or delivered.":
    "Recibe un aviso por correo o por el navegador en cuanto un viaje se empareja, se acepta o se entrega.",
  "Monthly B2B statements for reconciliation: agreed prices, the platform fee split, and what you pay or receive. Export as CSV or save as PDF.":
    "Estados de cuenta B2B mensuales para conciliar: precios acordados, el reparto de la comisión de la plataforma y lo que pagas o recibes. Exporta a CSV o guarda como PDF.",
  "Delivery receipt": "Recibo de entrega",
  "Proof of a finished delivery: when each stage happened, what evidence was recorded and the agreed amounts. Print it or save it as a PDF.":
    "Comprobante de una entrega terminada: cuándo ocurrió cada etapa, qué pruebas se registraron y los importes acordados. Imprímelo o guárdalo como PDF.",
  "Recurring schedules": "Programaciones recurrentes",
  "Post the same return trip or delivery automatically on the days you choose, from a saved template.":
    "Publica automáticamente el mismo viaje de regreso o la misma entrega los días que elijas, a partir de una plantilla guardada.",
  "Your own delivery performance and the neighbourhood's busiest corridors, computed from real loops, never from other businesses' details.":
    "Tu propio rendimiento de entregas y los corredores más activos del barrio, calculados a partir de circuitos reales y nunca de datos de otros negocios.",
  "Delivery operations": "Operaciones de entrega", "Delivery feasibility": "Viabilidad de entrega",
  "Your data is yours: download it, see where you are signed in, or delete your account. Read the full privacy notice at /privacy.":
    "Tus datos son tuyos: descárgalos, mira dónde has iniciado sesión o elimina tu cuenta. Lee el aviso de privacidad completo en /privacy.",

  // Signed-out state
  "You are not signed in on this browser. Your sign-in is kept per web address, so signing in on another address (such as a preview link) or in a private window does not carry over. Sign in below to continue.":
    "No has iniciado sesión en este navegador. Tu sesión se guarda por dirección web, así que iniciarla en otra dirección (como un enlace de vista previa) o en una ventana privada no se traslada. Inicia sesión abajo para continuar.",
  "Try again": "Intentar de nuevo",
  "Sign in to manage your fleet": "Inicia sesión para gestionar tu flota",
  "Post return trips, request deliveries, accept loops and build your savings ledger. Everything runs under row-level security as you.":
    "Publica viajes de regreso, solicita entregas, acepta circuitos y construye tu libro de ahorros. Todo se ejecuta con seguridad a nivel de fila como tú.",

  // Sign-in and sign-up
  "Sign in or create your account": "Inicia sesión o crea tu cuenta",
  "We email you a 6-digit code. No password to remember.": "Te enviamos un código de 6 dígitos por correo. No hay contraseña que recordar.",
  "Sign in with your password": "Inicia sesión con tu contraseña", "For accounts created with a password.": "Para cuentas creadas con contraseña.",
  "Check your email": "Revisa tu correo",
  "We sent a {n}-digit code to {email}. It can take a minute.": "Enviamos un código de {n} dígitos a {email}. Puede tardar un minuto.",
  "Tell us about your business": "Cuéntanos sobre tu negocio", "Step 2 of 3 · Your email is verified.": "Paso 2 de 3 · Tu correo está verificado.",
  "Confirm your mobile number": "Confirma tu número de móvil", "Step 3 of 3 · We text a code to be sure it's yours.": "Paso 3 de 3 · Te enviamos un SMS para confirmar que es tuyo.",
  "Email": "Correo electrónico", "Password": "Contraseña", "6-digit code": "Código de 6 dígitos",
  "Email me a code": "Envíame un código", "Verify and continue": "Verificar y continuar", "Please wait…": "Espera…", "Checking…": "Comprobando…",
  "Use your password": "Usa tu contraseña", "Prefer a code?": "¿Prefieres un código?", "Have an older account with a password?": "¿Tienes una cuenta antigua con contraseña?",
  "New here? Enter your email: we create your account once you confirm it.": "¿Eres nuevo? Escribe tu correo: creamos tu cuenta cuando lo confirmes.",
  "Use a different email": "Usar otro correo", "Resend code": "Reenviar código", "Resend in {n}s": "Reenviar en {n} s",
  "Welcome back": "Bienvenido de nuevo", "You're all set": "Todo listo", "Account ready": "Cuenta lista", "Number verified": "Número verificado",
  "Back to home": "Volver al inicio",

  // Privacy & data
  "Download your data": "Descarga tus datos", "Download my data": "Descargar mis datos",
  "Your profile, contact details, trips, deliveries, ledger, statements and notifications as one JSON file.":
    "Tu perfil, datos de contacto, viajes, entregas, libro, estados de cuenta y notificaciones en un solo archivo JSON.",
  "Where you are signed in": "Dónde has iniciado sesión", "If you do not recognise a device, end that session.": "Si no reconoces un dispositivo, cierra esa sesión.",
  "Most recent": "Más reciente", "End": "Cerrar", "Sign out everywhere": "Cerrar sesión en todas partes", "Unknown device": "Dispositivo desconocido",
  "Delete your account": "Elimina tu cuenta", "Permanent. There is no undo.": "Permanente. No se puede deshacer.", "Delete my account...": "Eliminar mi cuenta...",
  "Permanently delete": "Eliminar definitivamente", "Keep my account": "Mantener mi cuenta", "Your account has been deleted": "Tu cuenta ha sido eliminada",
  "Type {word} to confirm": "Escribe {word} para confirmar",
  "Thank you for trying BackhaulLoop.": "Gracias por probar BackhaulLoop.",
};
