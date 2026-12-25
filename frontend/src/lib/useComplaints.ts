'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api } from '@/lib/api';

/**
 * One page at a time of the signed-in person's complaints, with search and tabs.
 * Rows are light; photos and history are loaded by useComplaintDetail when one is opened.
 */
export function useComplaintList(enabled: boolean) {
  const [items, setItems] = useState<any[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [tab, setTab] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const load = useCallback(async (nextPage: number) => {
    const request = ++latest.current;
    setLoading(true);
    try {
      const data = await api.getComplaints({ tab: tab === 'all' ? undefined : tab, search, page: nextPage });
      if (request !== latest.current) return; // a newer search has replaced this one
      setItems((shown) => {
        if (nextPage === 1) return data.items;
        const known = new Set(shown.map((c) => c.id));
        return [...shown, ...data.items.filter((c: any) => !known.has(c.id))];
      });
      setCounts(data.counts);
      setTotal(data.total);
      setPage(nextPage);
      setError(null);
    } catch (err: any) {
      if (request === latest.current) setError(err.message || 'Could not load complaints.');
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [tab, search]);

  useEffect(() => {
    if (!enabled) return;
    const timer = setTimeout(() => load(1), search ? 350 : 0);
    return () => clearTimeout(timer);
  }, [enabled, load, search]);

  return {
    items, counts, total, loading, error, tab, setTab, search, setSearch,
    hasMore: items.length < total,
    loadMore: () => load(page + 1),
    reload: () => load(1),
  };
}

/** The opened complaint. The list row shows straight away while the full record loads. */
export function useComplaintDetail() {
  const [selected, setSelected] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const wanted = useRef<number | null>(null);

  const open = useCallback(async (id: number, preview?: any) => {
    wanted.current = id;
    setSelected((current: any) => (current?.id === id ? current : preview ?? null));
    setLoading(true);
    try {
      const full = await api.getComplaintById(id);
      if (wanted.current === id) setSelected(full);
      return full;
    } catch (err: any) {
      if (wanted.current === id) toast.error(err.message || 'Could not open this complaint.');
      return null;
    } finally {
      if (wanted.current === id) setLoading(false);
    }
  }, []);

  const close = useCallback(() => {
    wanted.current = null;
    setSelected(null);
    setLoading(false);
  }, []);

  return { selected, loading, open, close };
}
