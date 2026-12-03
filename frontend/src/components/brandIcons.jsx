/*
 * Small colourful contact icons (email, phone, WhatsApp, Instagram, LinkedIn, Facebook, website), drawn as simple
 * shapes in each service's familiar colour. Used on the Alumni cards and in the Alumni form.
 */
const Svg = ({ size = 18, children, title }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true}>{children}</svg>
);

export const EmailIcon = (p) => (
  <Svg {...p}><rect x="2" y="5" width="20" height="14" rx="3" fill="#ea4335" /><path d="M3.5 7l8.5 6 8.5-6" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></Svg>
);
export const PhoneIcon = (p) => (
  <Svg {...p}><rect x="2" y="2" width="20" height="20" rx="6" fill="#16a34a" /><path d="M9.2 6.5l1.3 2.6-1.2 1.2a8 8 0 0 0 4.4 4.4l1.2-1.2 2.6 1.3-.5 2.2c-.2.6-.8 1-1.4.9C10.4 17.4 6.6 13.6 6.1 8.4c0-.6.3-1.2.9-1.4z" fill="#fff" /></Svg>
);
export const WhatsAppIcon = (p) => (
  <Svg {...p}><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2z" fill="#25d366" /><path d="M9 7.5c.3 0 .5 0 .7.5l.8 1.9c.1.3 0 .5-.2.7l-.6.7c.8 1.5 2 2.6 3.4 3.3l.7-.8c.2-.2.4-.3.7-.2l1.9.9c.3.1.4.4.4.6-.1 1.1-1 1.9-2.1 1.9-3.3-.2-6.4-3.3-6.6-6.6 0-1.1.8-2 1.9-2.1z" fill="#fff" /></Svg>
);
export const InstagramIcon = (p) => (
  <Svg {...p}>
    <defs><linearGradient id="ig-grad" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor="#feda75" /><stop offset=".35" stopColor="#fa7e1e" /><stop offset=".6" stopColor="#d62976" /><stop offset=".85" stopColor="#962fbf" /><stop offset="1" stopColor="#4f5bd5" /></linearGradient></defs>
    <rect x="2" y="2" width="20" height="20" rx="6" fill="url(#ig-grad)" /><rect x="6" y="6" width="12" height="12" rx="4" fill="none" stroke="#fff" strokeWidth="1.8" /><circle cx="12" cy="12" r="2.8" fill="none" stroke="#fff" strokeWidth="1.8" /><circle cx="16.3" cy="7.7" r="1" fill="#fff" />
  </Svg>
);
export const LinkedInIcon = (p) => (
  <Svg {...p}><rect x="2" y="2" width="20" height="20" rx="4" fill="#0a66c2" /><rect x="6" y="10" width="2.6" height="8" fill="#fff" /><circle cx="7.3" cy="7" r="1.6" fill="#fff" /><path d="M10.6 10h2.5v1.2c.5-.8 1.4-1.4 2.6-1.4 2 0 2.9 1.2 2.9 3.4V18h-2.6v-4.4c0-1-.4-1.6-1.3-1.6s-1.5.7-1.5 1.7V18h-2.6z" fill="#fff" /></Svg>
);
export const FacebookIcon = (p) => (
  <Svg {...p}><circle cx="12" cy="12" r="10" fill="#1877f2" /><path d="M13.3 22v-7h2.3l.4-2.8h-2.7v-1.8c0-.8.3-1.4 1.4-1.4H16V6.5c-.3 0-1.1-.1-2-.1-2 0-3.4 1.2-3.4 3.5v2.3H8.4V15h2.3v7z" fill="#fff" /></Svg>
);
export const WebIcon = (p) => (
  <Svg {...p}><circle cx="12" cy="12" r="10" fill="#475569" /><path d="M2.5 12h19M12 2.5c2.6 2.6 3.8 6 3.8 9.5S14.6 18.9 12 21.5M12 2.5C9.4 5.1 8.2 8.5 8.2 12s1.2 6.9 3.8 9.5" fill="none" stroke="#fff" strokeWidth="1.4" /></Svg>
);
