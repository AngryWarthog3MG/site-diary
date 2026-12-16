'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { SearchIcon } from '@/components/search-icon';

/** Search, in the phone's top bar beside Home (README R204). Not drawn on the search page itself. */
export function SearchButton() {
  const pathname = usePathname();
  const project = useSearchParams().get('project');
  if (pathname === '/search') return null;
  return <Link className="menu-button search-button" href={`/search${project ? `?project=${project}` : ''}`} aria-label="Search"><SearchIcon /></Link>;
}
