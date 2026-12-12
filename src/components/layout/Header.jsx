import React, { useState, useEffect, useRef } from 'react';
import { Bell, Search, Menu, ChevronDown, LogOut, Settings as SettingsIcon, ShieldCheck, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useBudget } from '../../context/BudgetContext';
import { useNavigate, useLocation } from 'react-router-dom';
import { LegalModal } from '../common/LegalModal';

export const Header = ({ pageTitle = 'Dashboard', onMenuToggle }) => {
  const { user, logout, isFaculty, isHod } = useAuth();
  const {
    proposals,
    notifications: dbNotifications = [],
    markNotificationRead,
    markAllNotificationsRead
  } = useBudget();
  const navigate = useNavigate();
  const location = useLocation();
  const currentRouteKey = `${location.pathname}${location.search}`;
  const [notificationOpenRoute, setNotificationOpenRoute] = useState(null);
  const showNotifications = notificationOpenRoute === currentRouteKey;
  const setShowNotifications = (open) => {
    setNotificationOpenRoute(open ? currentRouteKey : null);
  };
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearedNotificationIds, setClearedNotificationIds] = useState(() => {
    try {
      const storageKey = `cbm_cleared_notifications_${user?.id || user?.email || 'default'}`;
      const saved = sessionStorage.getItem(storageKey);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [showUserDropdown, setShowUserDropdown] = useState(false);
  const [showLegalModal, setShowLegalModal] = useState(false);
  const dropdownRef = useRef(null);
  const notificationRef = useRef(null);

  const handleLogout = () => {
    logout();
    navigate(isFaculty ? '/faculty/login' : '/login');
  };

  // Close dropdowns on outside click
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setShowUserDropdown(false);
      }
      if (notificationRef.current && !notificationRef.current.contains(event.target)) {
        setNotificationOpenRoute(null);
        setConfirmClearAll(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  // Combine real database notifications (e.g., cancellation requests/decisions) with recent proposal updates
  const proposalNotifications = (proposals || []).slice(0, 5).map((p) => {
    let title = p.title || 'Proposal Update';
    let text = `${p.category || 'General'} • Requested: ₹${Number(p.amount || 0).toLocaleString('en-IN')}`;
    let time = p.proposalDate || p.date ? new Date(p.proposalDate || p.date).toLocaleDateString() : 'Recent';

    const sLower = (p.status || '').toLowerCase();
    const ssLower = (p.settlementStatus || '').toLowerCase();
    const isSettled = sLower === 'settled' || ssLower === 'settled';

    if (sLower === 'cancelled') {
      title = `Cancelled: ${p.title}`;
      text = `Proposal cancellation approved by Admin.`;
    } else if (p.cancellationStatus === 'Requested') {
      title = `Cancellation Pending: ${p.title}`;
      text = `Awaiting Admin decision on cancellation request.`;
    } else if (isSettled) {
      title = `Settled: ${p.title}`;
      text = `Finalized settlement ₹${Number(p.settlementAmount ?? p.amount ?? 0).toLocaleString('en-IN')} for ${p.category || 'department'}.`;
    } else if (sLower === 'accepted' || sLower === 'approved') {
      title = `Accepted: ${p.title}`;
      text = `₹${Number(p.approvedAmount || p.amount || 0).toLocaleString('en-IN')} accepted for ${p.category || 'department'}.`;
    } else if (sLower === 'pending') {
      title = `Pending: ${p.title}`;
      text = `Awaiting evaluation by Admin.`;
    } else if (sLower === 'rejected') {
      title = `Rejected: ${p.title}`;
      text = p.adminRemarks ? `Remarks: ${p.adminRemarks}` : `Proposal was rejected (scheduled for deletion in 24h).`;
    }

    return {
      id: `prop-${p.dbId || p.id || p.proposalNumber}`,
      title,
      time,
      text,
      status: p.status,
      isDbNotification: false,
      isRead: true
    };
  });

  const formattedDbNotifications = (dbNotifications || []).map((n) => ({
    id: n.id,
    title: n.title,
    time: n.createdAt ? new Date(n.createdAt).toLocaleDateString() : 'New',
    text: n.message,
    isDbNotification: true,
    isRead: Boolean(n.isRead),
    proposalId: n.proposalId
  }));

  const clearedSet = new Set(clearedNotificationIds);
  const allNotifications = [...formattedDbNotifications, ...proposalNotifications].slice(0, 10);
  const notifications = allNotifications.filter((n) => !clearedSet.has(n.id));
  const unreadCount = notifications.filter((n) => n.isDbNotification && !n.isRead).length;

  const handleClearAllNotifications = () => {
    const idsToClear = allNotifications.map((n) => n.id);
    const updated = Array.from(new Set([...clearedNotificationIds, ...idsToClear]));
    setClearedNotificationIds(updated);
    try {
      const storageKey = `cbm_cleared_notifications_${user?.id || user?.email || 'default'}`;
      sessionStorage.setItem(storageKey, JSON.stringify(updated));
    } catch {
      // Ignore storage quota/availability errors
    }
    if (unreadCount > 0 && markAllNotificationsRead) {
      markAllNotificationsRead();
    }
    setConfirmClearAll(false);
  };

  const userInitial = user?.name ? user.name.charAt(0).toUpperCase() : (isFaculty ? 'F' : 'A');
  const userName = user?.name || (isFaculty ? 'Faculty Member' : 'Admin User');
  const userEmail = user?.email || (isFaculty ? 'faculty@kongu.edu' : 'admin@kongu.edu');
  const userDesignation = isFaculty
    ? (user?.designation || 'Faculty Member')
    : isHod
      ? (user?.designation || 'Department Head / HOD')
      : 'CSE Budget Officer';

  return (
    <>
      <header className="cbm-header">
        {/* Left side: Hamburger & Page Title */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
          <button
            onClick={onMenuToggle}
            style={{
              background: 'transparent',
              border: '1px solid var(--border)',
              color: 'var(--text-heading)',
              cursor: 'pointer',
              padding: '6px 8px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 'var(--radius-sm)'
            }}
            className="lg:hidden"
            aria-label="Toggle navigation menu"
          >
            <Menu size={18} />
          </button>

          <div style={{ minWidth: 0 }}>
            <h1 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-heading)', lineHeight: 1.2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {pageTitle}
            </h1>
            <p style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              <span>{userName}</span> • <span style={{ color: 'var(--text-subtle)' }}>{userDesignation}</span>
            </p>
          </div>
        </div>

        {/* Right side: Search, Notifications & Profile dropdown */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
          {/* Quick Search */}
          <div style={{ position: 'relative', width: 220 }} className="hidden sm:block">
            <Search size={14} style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: 'var(--slate-400)' }} />
            <input
              type="text"
              placeholder="Search budgets..."
              style={{
                width: '100%',
                height: 38,
                paddingLeft: 34,
                paddingRight: 12,
                fontSize: 13,
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border)',
                backgroundColor: 'var(--bg-page)',
                outline: 'none',
                color: 'var(--text-heading)'
              }}
            />
          </div>

          {/* Notification Bell Icon */}
          <div style={{ position: 'relative' }} ref={notificationRef}>
            <button
              onClick={() => {
                setShowNotifications(!showNotifications);
                setShowUserDropdown(false);
              }}
              style={{
                width: 38,
                height: 38,
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                color: 'var(--text-heading)',
                position: 'relative',
                transition: 'background-color 0.15s ease'
              }}
              aria-label="Notifications"
            >
              <Bell size={16} />
              {notifications.length > 0 && (
                <span
                  style={{
                    position: 'absolute',
                    top: 6,
                    right: 6,
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    backgroundColor: 'var(--primary)',
                    border: '1px solid var(--bg-surface)'
                  }}
                />
              )}
            </button>

            {/* Notifications Popover */}
            {showNotifications && (
              <div
                style={{
                  position: 'absolute',
                  right: 0,
                  top: 42,
                  width: 'min(380px, calc(100vw - 24px))',
                  backgroundColor: 'var(--bg-surface)',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border)',
                  boxShadow: 'var(--shadow-dropdown)',
                  padding: 16,
                  zIndex: 100
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 12, paddingBottom: 10, borderBottom: '1px solid var(--border)' }}>
                  <h4 style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-heading)', margin: 0 }}>Department Notifications</h4>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={() => markAllNotificationsRead && markAllNotificationsRead()}
                        style={{
                          fontSize: 11,
                          fontWeight: 600,
                          color: 'var(--primary)',
                          background: 'transparent',
                          border: 'none',
                          cursor: 'pointer',
                          padding: 0
                        }}
                      >
                        Mark all read
                      </button>
                    )}
                    {notifications.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setConfirmClearAll(true)}
                        style={{
                          fontSize: 11,
                          fontWeight: 600,
                          color: 'var(--danger-text)',
                          background: 'transparent',
                          border: 'none',
                          cursor: 'pointer',
                          padding: 0
                        }}
                      >
                        Clear All
                      </button>
                    )}
                    <span style={{ fontSize: 11, color: 'var(--primary)', fontWeight: 600, backgroundColor: 'var(--primary-subtle)', padding: '2px 6px', borderRadius: 4 }}>
                      {unreadCount > 0 ? `${unreadCount} Unread` : `${notifications.length} ${notifications.length === 1 ? 'Update' : 'Updates'}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setShowNotifications(false);
                        setConfirmClearAll(false);
                      }}
                      aria-label="Close notifications"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: 24,
                        height: 24,
                        borderRadius: 'var(--radius-sm)',
                        background: 'transparent',
                        border: '1px solid transparent',
                        color: 'var(--text-muted)',
                        cursor: 'pointer',
                        padding: 0
                      }}
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>
                {confirmClearAll && notifications.length > 0 && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '8px 10px',
                      marginBottom: 10,
                      borderRadius: 'var(--radius-sm)',
                      backgroundColor: 'var(--danger-bg)',
                      border: '1px solid var(--danger-border)',
                      fontSize: 11.5,
                      color: 'var(--danger-text)'
                    }}
                  >
                    <span style={{ fontWeight: 600 }}>Clear all notifications?</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                      <button
                        type="button"
                        onClick={() => setConfirmClearAll(false)}
                        style={{
                          fontSize: 11,
                          fontWeight: 600,
                          padding: '3px 8px',
                          borderRadius: 'var(--radius-sm)',
                          backgroundColor: 'var(--bg-surface)',
                          border: '1px solid var(--border)',
                          color: 'var(--text-heading)',
                          cursor: 'pointer'
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleClearAllNotifications}
                        style={{
                          fontSize: 11,
                          fontWeight: 600,
                          padding: '3px 8px',
                          borderRadius: 'var(--radius-sm)',
                          backgroundColor: 'var(--danger-text)',
                          border: '1px solid var(--danger-text)',
                          color: '#FFFFFF',
                          cursor: 'pointer'
                        }}
                      >
                        Confirm
                      </button>
                    </div>
                  </div>
                )}
                {notifications.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '20px 8px', color: 'var(--text-muted)', fontSize: 12.5 }}>
                    No new proposal or department notifications.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 'min(340px, calc(100vh - 160px))', overflowY: 'auto', paddingRight: 2 }}>
                    {notifications.map(n => (
                      <div
                        key={n.id}
                        onClick={() => {
                          if (n.isDbNotification && !n.isRead && markNotificationRead) {
                            markNotificationRead(n.id);
                          }
                          if (n.isDbNotification) {
                            setShowNotifications(false);
                            setConfirmClearAll(false);
                            navigate(isFaculty ? '/faculty/proposals' : isHod ? '/hod/events' : '/proposals');
                          }
                        }}
                        style={{
                          padding: '10px 12px',
                          borderRadius: 'var(--radius-sm)',
                          backgroundColor: n.isDbNotification && !n.isRead ? 'var(--warning-bg)' : 'var(--bg-page)',
                          border: n.isDbNotification && !n.isRead ? '1px solid var(--warning-border)' : '1px solid var(--border-subtle)',
                          cursor: n.isDbNotification ? 'pointer' : 'default'
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12, fontWeight: 600 }}>
                          <span style={{ color: 'var(--text-heading)' }}>{n.title}</span>
                          <span style={{ color: 'var(--text-subtle)', fontSize: 11, flexShrink: 0 }}>{n.time}</span>
                        </div>
                        <p style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4, marginBottom: 0 }}>{n.text}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* User Profile Pill & Dropdown */}
          <div style={{ position: 'relative' }} ref={dropdownRef}>
            <button
              onClick={() => {
                setShowUserDropdown(!showUserDropdown);
                setShowNotifications(false);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                height: 38,
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border)',
                cursor: 'pointer',
                padding: '3px 10px 3px 4px',
                borderRadius: 'var(--radius-md)',
                transition: 'background-color 0.15s ease'
              }}
            >
              <div
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 4,
                  backgroundColor: 'var(--primary)',
                  color: '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 700,
                  fontSize: 13
                }}
              >
                {userInitial}
              </div>
              <div style={{ textAlign: 'left' }} className="hidden sm:block">
                <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-heading)' }}>{userName}</div>
              </div>
              <ChevronDown size={13} style={{ color: 'var(--slate-400)' }} />
            </button>

            {/* User Dropdown Menu */}
            {showUserDropdown && (
              <div
                style={{
                  position: 'absolute',
                  right: 0,
                  top: 40,
                  width: 'min(230px, calc(100vw - 32px))',
                  backgroundColor: 'var(--bg-surface)',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border)',
                  boxShadow: 'var(--shadow-dropdown)',
                  padding: '4px 0',
                  zIndex: 100
                }}
              >
                <div style={{ padding: '8px 12px', borderBottom: '1px solid var(--border)' }}>
                  <p style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-heading)' }}>{userName}</p>
                  <p style={{ fontSize: 11, color: 'var(--text-muted)' }}>{userEmail}</p>
                </div>

                <button
                  onClick={() => {
                    setShowUserDropdown(false);
                    if (isFaculty || user?.role === 'faculty') {
                      navigate('/faculty/profile');
                    } else if (isHod || user?.role === 'hod') {
                      navigate('/hod/profile');
                    } else {
                      navigate('/settings');
                    }
                  }}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '8px 12px',
                    fontSize: 12.5,
                    fontWeight: 500,
                    color: 'var(--text-body)',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    textAlign: 'left'
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-page)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                >
                  <SettingsIcon size={14} style={{ color: 'var(--slate-400)' }} />
                  <span>{isHod ? 'HOD Profile' : 'Account Settings'}</span>
                </button>

                <button
                  onClick={() => {
                    setShowUserDropdown(false);
                    setShowLegalModal(true);
                  }}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '8px 12px',
                    fontSize: 12.5,
                    fontWeight: 500,
                    color: 'var(--text-body)',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    textAlign: 'left'
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--bg-page)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                >
                  <ShieldCheck size={14} style={{ color: 'var(--slate-400)' }} />
                  <span>Institutional Policies</span>
                </button>

                <div style={{ borderTop: '1px solid var(--border)', margin: '4px 0' }} />

                <button
                  onClick={handleLogout}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '8px 12px',
                    fontSize: 12.5,
                    fontWeight: 600,
                    color: 'var(--danger)',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    textAlign: 'left'
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--danger-bg)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                >
                  <LogOut size={14} />
                  <span>Sign Out</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Institutional Legal & Policy Modal */}
      {showLegalModal && (
        <LegalModal
          isOpen={showLegalModal}
          onClose={() => setShowLegalModal(false)}
        />
      )}
    </>
  );
};
