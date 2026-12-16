import { Button } from '../../components/ui';
export default function NotFound() {
  return (
    <div className="container-page py-24 text-center">
      <div className="font-serif text-7xl text-gold-500">404</div>
      <h1 className="mt-4 text-2xl font-semibold">Page not found</h1>
      <p className="mt-2 text-navy-400">The page you are looking for does not exist or has been moved.</p>
      <Button className="mt-6" to="/">Back to home</Button>
    </div>
  );
}
