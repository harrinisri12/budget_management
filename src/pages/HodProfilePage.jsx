import React from 'react';
import { useNavigate } from 'react-router-dom';
import { HodLayout } from '../components/layout/HodLayout';
import { useAuth } from '../context/AuthContext';
import { Button } from '../components/common/Button';
import { ChangePasswordSection } from '../components/common/ChangePasswordSection';
import { Mail, Shield, Building, UserCheck, Award, LogOut } from 'lucide-react';

export const HodProfilePage = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const userInitial = user?.name ? user.name.charAt(0).toUpperCase() : 'H';

  return (
    <HodLayout pageTitle="Profile">
      <div style={{ maxWidth: 840, margin: '0 auto', width: '100%', display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--primary)', letterSpacing: '0.05em' }}>
              OFFICIAL HOD RECORD
            </span>
          </div>
          <h1 style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-heading)', margin: 0 }}>
            HOD Profile &amp; Account
          </h1>
          <p style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 4, marginBottom: 0 }}>
            Institutional profile for the Head of Department, Computer Science and Engineering.
          </p>
        </div>

        {/* Profile Summary Card */}
        <section className="cbm-section">
          <div className="cbm-section-header" style={{ alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              {user?.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt={user?.name || 'HOD'}
                  style={{
                    width: 56,
                    height: 56,
                    borderRadius: 'var(--radius-md)',
                    objectFit: 'cover',
                    border: '1px solid var(--border)',
                    flexShrink: 0
                  }}
                />
              ) : (
                <div
                  style={{
                    width: 56,
                    height: 56,
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--primary)',
                    color: '#FFFFFF',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 22,
                    fontWeight: 700,
                    flexShrink: 0
                  }}
                >
                  {userInitial}
                </div>
              )}
              <div>
                <h2 className="cbm-section-title" style={{ marginBottom: 2 }}>
                  {user?.name || 'Head of Department'}
                </h2>
                <p className="cbm-section-subtitle" style={{ margin: 0 }}>
                  {user?.designation || 'Department Head / HOD'}
                </p>
              </div>
            </div>

            <Button
              type="button"
              variant="danger"
              icon={LogOut}
              onClick={handleLogout}
              style={{ height: 36, fontSize: 12.5 }}
            >
              Logout
            </Button>
          </div>

          {/* Read-only Details Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 18, marginTop: 6 }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
              <div style={{ width: 32, height: 32, borderRadius: 6, backgroundColor: 'var(--gold-subtle)', color: 'var(--gold-text)', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid var(--gold-border)', flexShrink: 0 }}>
                <UserCheck size={15} />
              </div>
              <div>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>HOD Name</span>
                <p style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-heading)', margin: '2px 0 0 0' }}>
                  {user?.name || '—'}
                </p>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
              <div style={{ width: 32, height: 32, borderRadius: 6, backgroundColor: 'var(--gold-subtle)', color: 'var(--gold-text)', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid var(--gold-border)', flexShrink: 0 }}>
                <Shield size={15} />
              </div>
              <div>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Employee ID</span>
                <p style={{ fontSize: 13, fontWeight: 700, fontFamily: 'monospace', color: 'var(--text-heading)', margin: '2px 0 0 0' }}>
                  {user?.employeeId || '—'}
                </p>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
              <div style={{ width: 32, height: 32, borderRadius: 6, backgroundColor: 'var(--gold-subtle)', color: 'var(--gold-text)', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid var(--gold-border)', flexShrink: 0 }}>
                <Award size={15} />
              </div>
              <div>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Designation</span>
                <p style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--gold-text)', margin: '2px 0 0 0' }}>
                  {user?.designation || 'Department Head / HOD'}
                </p>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
              <div style={{ width: 32, height: 32, borderRadius: 6, backgroundColor: 'var(--gold-subtle)', color: 'var(--gold-text)', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid var(--gold-border)', flexShrink: 0 }}>
                <Building size={15} />
              </div>
              <div>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Department</span>
                <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-heading)', margin: '2px 0 0 0' }}>
                  {user?.department || 'Computer Science and Engineering (CSE)'}
                </p>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
              <div style={{ width: 32, height: 32, borderRadius: 6, backgroundColor: 'var(--gold-subtle)', color: 'var(--gold-text)', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid var(--gold-border)', flexShrink: 0 }}>
                <Mail size={15} />
              </div>
              <div>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Email Address</span>
                <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-heading)', margin: '2px 0 0 0', wordBreak: 'break-all' }}>
                  {user?.email || '—'}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Change Password Section */}
        <ChangePasswordSection
          subtitle="Update your HOD portal authentication password"
          idPrefix="hod"
        />
      </div>
    </HodLayout>
  );
};
