import Form from 'next/form';
import { SearchIcon } from '@/components/search-icon';

/** The box on the home page (README R204): type, press Go, land on the results. An ordinary form, so it works before the page has woken up. */
export function SearchBox({ projectId }: { projectId: string }) {
  return (
    <Form className="searchbox" action="/search" role="search">
      <input type="hidden" name="project" value={projectId} />
      <SearchIcon />
      <input className="searchbox__input" type="search" name="q" placeholder="Search pages, files and records" aria-label="Search pages, files and records" autoComplete="off" enterKeyHint="search" />
    </Form>
  );
}
