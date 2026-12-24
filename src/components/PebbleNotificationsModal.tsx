import React from 'react';
import { X, CheckCheck } from 'lucide-react';
import type { NotificationItem } from '../types';

interface PebbleNotificationsModalProps {
  isOpen: boolean;
  onClose: () => void;
  notifications: NotificationItem[];
  onMarkAllRead: () => void;
}

export const PebbleNotificationsModal: React.FC<PebbleNotificationsModalProps> = ({
  isOpen,
  onClose,
  notifications,
  onMarkAllRead,
}) => {
  if (!isOpen) return null;

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#2E1A47]/18 backdrop-blur-[2px] flex items-start justify-end p-4 pt-20 sm:pr-8"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pebble-heading"
      onClick={onClose}
    >
      <div
        className="bg-[#FAF8FD] border border-[#DDD5EB] rounded-2xl max-w-sm w-full p-5 flex flex-col gap-4 text-[#2E223D] max-h-[75vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-[#E8E2F2] pb-3">
          <div>
            <h2 id="pebble-heading" className="font-display text-base font-semibold text-[#2E223D]">
              Pebble Notifications
            </h2>
            <p className="text-xs text-[#655B75] mt-0.5 tabular-nums">
              {unreadCount > 0 ? `${unreadCount} quiet update${unreadCount === 1 ? '' : 's'}` : 'All caught up'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close notifications"
            className="w-7 h-7 rounded-full hover:bg-[#ECE7F6] flex items-center justify-center text-[#655B75] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#ECE7F6]">
          {notifications.length === 0 ? (
            <p className="text-center py-8 text-sm text-[#655B75]">
              All quiet. No notifications waiting.
            </p>
          ) : (
            notifications.map((item) => (
              <div key={item.id} className="py-3 first:pt-0 last:pb-0 flex items-start gap-3">
                {/* Static gray-violet pebble indicator — never red, never pulsing */}
                <span
                  aria-label={item.read ? 'Read' : 'Unread'}
                  className={`mt-1.5 w-2.5 h-2.5 rounded-full shrink-0 ${
                    item.read ? 'bg-[#DDD6E8]' : 'bg-[#8F86A0]'
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className={`text-sm ${item.read ? 'text-[#655B75]' : 'font-medium text-[#2E223D]'}`}>
                      {item.title}
                    </span>
                    <span className="text-[11px] text-[#7D748E] tabular-nums shrink-0">
                      {new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <p className="text-xs text-[#655B75] mt-1 leading-relaxed">{item.message}</p>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="flex items-center justify-between pt-3 border-t border-[#E8E2F2] text-xs text-[#655B75]">
          <span>Static gray-violet pebbles</span>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#ECE7F6] hover:bg-[#E2DAF1] text-[#4A237A] font-medium transition-colors"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Mark read</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
