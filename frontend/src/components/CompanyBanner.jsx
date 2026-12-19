import { Link } from 'react-router-dom';
import banner from '../assets/impres-banner.png';

/** Company banner (Subiksham Software Solutions · IMPRES ERP) at the top of the start and sign-in pages; a click opens the start page. */
export default function CompanyBanner() {
  return (
    <Link to="/" className="co-banner" aria-label="IMPRES ERP: choose a module">
      <img src={banner} alt="Subiksham Software Solutions Pvt. Ltd. · IMPRES ERP, Effective Institution Automation" width="1247" height="130" />
    </Link>
  );
}
