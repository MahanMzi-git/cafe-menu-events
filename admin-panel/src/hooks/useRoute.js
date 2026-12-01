import { useEffect, useState } from 'react';
import { nav } from '../services/content.js';
const current = () => {
  const id = location.hash.replace('#/', '').split('?')[0];
  return nav.some(n => n.id === id) ? id : 'dashboard';
};
export default function useRoute() {
  const [page, setPage] = useState(current);
  useEffect(() => {
    const update = () => {
      setPage(current());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  return [page, id => {
    location.hash = `/${id}`;
  }];
}
