'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell } from 'lucide-react';
import { api } from '@/lib/api';
import { useLang } from '@/lib/i18n';
import { cx, formatDateTime } from '@/components/ui';

const REFRESH_MS = 120_000;

export function NotificationBell({ onOpenComplaint }: { onOpenComplaint?: (id: number) => void }) {
  const { t } = useLang();
  const [items, setItems] = useState<any[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    if (document.hidden) return;
    try {
      const data = await api.getNotifications();
      setItems(data.items);
      setUnread(data.unread);
    } catch { /* tried again on the next refresh */ }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('mousedown', onClick);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('mousedown', onClick); window.removeEventListener('keydown', onKey); };
  }, [open]);

  const markAll = async () => {
    setUnread(0);
    setItems((list) => list.map((n) => ({ ...n, is_read: true })));
    await api.markAllNotificationsRead().catch(load);
  };

  const pick = (n: any) => {
    if (!n.is_read) {
      setUnread((count) => Math.max(0, count - 1));
      setItems((list) => list.map((x) => (x.id === n.id ? { ...x, is_read: true } : x)));
      api.markNotificationRead(n.id).catch(load);
    }
    if (n.complaint_id && onOpenComplaint) {
      setOpen(false);
      onOpenComplaint(n.complaint_id);
    }
  };

  return (
    <div ref={box} className="relative">
      <button
        onClick={() => { setOpen(!open); if (!open) load(); }}
        aria-label={unread ? t('Notifications, {n} unread', { n: unread }) : t('Notifications')}
        aria-expanded={open}
        className="relative cursor-pointer rounded-lg border border-slate-200 p-2 text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
      >
        <Bell className="h-4 w-4" />
        {unread > 0 && (
          <span className="absolute -right-1.5 -top-1.5 min-w-4 rounded-full bg-red-600 px-1 text-center text-[10px] font-semibold leading-4 text-white">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed inset-x-3 top-16 z-30 rounded-xl border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900 sm:absolute sm:inset-x-auto sm:right-0 sm:top-11 sm:w-96">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
            <p className="text-sm font-semibold text-slate-900 dark:text-white">{t('Notifications')}</p>
            {unread > 0 && (
              <button onClick={markAll} className="cursor-pointer text-xs font-medium text-blue-600 hover:underline dark:text-blue-400">{t('Mark all as read')}</button>
            )}
          </div>
          {items.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-slate-500">{t('Nothing yet. Updates on your complaints appear here.')}</p>
          ) : (
            <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
              {items.map((n) => (
                <li key={n.id}>
                  <button onClick={() => pick(n)} className="flex w-full cursor-pointer gap-3 px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <span className={cx('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.is_read ? 'bg-transparent' : 'bg-blue-600')} />
                    <span className="min-w-0">
                      <span className="block text-sm text-slate-700 dark:text-slate-200">{t(n.message)}</span>
                      <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">{formatDateTime(n.created_at)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
