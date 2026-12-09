import Link from 'next/link';

export function Footer() {
  return (
    <footer className="footer">
      <Link className="brand" href="/">
        <span className="brand-mark">c.</span>
        <span>chapter<span className="brand-light"> &amp; co.</span></span>
      </Link>
      <p>Books for becoming. © {new Date().getFullYear()} Chapter &amp; Co.</p>
      <div>
        <Link href="/sell">Become a seller</Link>
        <Link href="/account">Your library</Link>
        <a href="https://support.chapternco.online">Contact Support</a>
      </div>
    </footer>
  );
}
