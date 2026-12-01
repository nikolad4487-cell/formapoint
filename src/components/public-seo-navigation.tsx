import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useSeoPublic } from '../hooks/use-seo';
import { cleanPath, isPrivatePath } from '../../seo/pages.mjs';
import { isAdminPortal } from '../lib/portal';
export function PublicSeoNavigation() {
  const { pathname } = useLocation(),
    navigate = useNavigate();
  const enabled = !isPrivatePath(pathname) && !isAdminPortal();
  const seo = useSeoPublic(enabled);
  const redirect = enabled ? seo.data?.redirects.find((r) => r.source_path === pathname) : null;
  useEffect(() => {
    if (redirect && cleanPath(redirect.target_path) && !isPrivatePath(redirect.target_path))
      navigate(redirect.target_path, { replace: true });
  }, [redirect, navigate]);
  return null;
}
