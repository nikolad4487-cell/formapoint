import { useLocation } from 'react-router-dom';
import { useSeoPublic } from '../hooks/use-seo';
import { extendedPage } from '../../seo/center.mjs';
import { LoadingSkeleton, ErrorState, PageHeader } from '../components/common';
import { NotFound } from './public';
export function SeoPublicPage() {
  const { pathname } = useLocation();
  const q = useSeoPublic();
  if (q.isPending) return <LoadingSkeleton />;
  if (q.isError) return <ErrorState retry={() => void q.refetch()} />;
  const page = extendedPage(pathname, q.data);
  if (!page) return <NotFound />;
  return (
    <div className="container narrow section">
      <PageHeader title={page.heading} />
      <div className="seo-prose" dangerouslySetInnerHTML={{ __html: page.body }} />
    </div>
  );
}
