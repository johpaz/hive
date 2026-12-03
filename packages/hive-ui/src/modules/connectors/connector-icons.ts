/**
 * Logos reales de cada servicio, por id del catálogo (ver assets/connectors/ATTRIBUTION.md).
 * Un conector sin logo cae a su inicial en la tarjeta. Se mantiene a mano: al añadir un
 * conector, suma su archivo en assets/connectors/ y una línea aquí.
 */
import logoAhrefs from "@/assets/connectors/ahrefs.svg";
import logoAirtable from "@/assets/connectors/airtable.svg";
import logoAtlassian from "@/assets/connectors/atlassian.svg";
import logoCanva from "@/assets/connectors/canva.png";
import logoClickup from "@/assets/connectors/clickup.svg";
import logoCloudflare from "@/assets/connectors/cloudflare.svg";
import logoFireflies from "@/assets/connectors/fireflies.png";
import logoGoogleCalendar from "@/assets/connectors/google-calendar.svg";
import logoGoogleDrive from "@/assets/connectors/google-drive.svg";
import logoGoogleGmail from "@/assets/connectors/google-gmail.svg";
import logoGranola from "@/assets/connectors/granola.svg";
import logoIntercom from "@/assets/connectors/intercom.svg";
import logoJotform from "@/assets/connectors/jotform.png";
import logoLinear from "@/assets/connectors/linear.svg";
import logoMercadoPago from "@/assets/connectors/mercado-pago.svg";
import logoMiro from "@/assets/connectors/miro.svg";
import logoMixpanel from "@/assets/connectors/mixpanel.svg";
import logoMonday from "@/assets/connectors/monday.svg";
import logoNeon from "@/assets/connectors/neon.svg";
import logoNetlify from "@/assets/connectors/netlify.svg";
import logoNotion from "@/assets/connectors/notion.svg";
import logoPaypal from "@/assets/connectors/paypal.svg";
import logoPosthog from "@/assets/connectors/posthog.svg";
import logoSemrush from "@/assets/connectors/semrush.svg";
import logoSentry from "@/assets/connectors/sentry.svg";
import logoStripe from "@/assets/connectors/stripe.svg";
import logoSupabase from "@/assets/connectors/supabase.svg";
import logoTodoist from "@/assets/connectors/todoist.svg";
import logoVercel from "@/assets/connectors/vercel.svg";
import logoWebflow from "@/assets/connectors/webflow.svg";
import logoWix from "@/assets/connectors/wix.svg";
import logoZapier from "@/assets/connectors/zapier.svg";

export const CONNECTOR_ICONS: Record<string, string> = {
  ahrefs: logoAhrefs,
  airtable: logoAirtable,
  atlassian: logoAtlassian,
  canva: logoCanva,
  clickup: logoClickup,
  cloudflare: logoCloudflare,
  fireflies: logoFireflies,
  "google-calendar": logoGoogleCalendar,
  "google-drive": logoGoogleDrive,
  "google-gmail": logoGoogleGmail,
  granola: logoGranola,
  intercom: logoIntercom,
  jotform: logoJotform,
  linear: logoLinear,
  "mercado-pago": logoMercadoPago,
  miro: logoMiro,
  mixpanel: logoMixpanel,
  monday: logoMonday,
  neon: logoNeon,
  netlify: logoNetlify,
  notion: logoNotion,
  paypal: logoPaypal,
  posthog: logoPosthog,
  semrush: logoSemrush,
  sentry: logoSentry,
  stripe: logoStripe,
  supabase: logoSupabase,
  todoist: logoTodoist,
  vercel: logoVercel,
  webflow: logoWebflow,
  wix: logoWix,
  zapier: logoZapier,
};
