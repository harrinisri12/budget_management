import React from 'react';
import { FacultyLayout } from '../components/layout/FacultyLayout';
import { useAuth } from '../context/AuthContext';
import { Mail, Shield, Building, UserCheck } from 'lucide-react';
import { ChangePasswordSection } from '../components/common/ChangePasswordSection';

export const FacultyProfilePage = () => {
  const { user } = useAuth();

  return (
    <FacultyLayout pageTitle="Faculty Profile">
      <div style={{ maxWidth: 840, margin: '0 auto', width: '100%', display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--primary)', letterSpacing: '0.05em' }}>
              OFFICIAL FACULTY RECORD
            </span>
          </div>
          <h1 style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-heading)', margin: 0 }}>Faculty Profile & Credentials</h1>
          <p style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 4, marginBottom: 0 }}>
            Your official Kongu Engineering College faculty portal record and account security settings.
          </p>
        </div>

        {/* SECTION 1: Profile Info */}
        <section className="cbm-section">
          <div className="cbm-section-header">
            <div>
              <h2 className="cbm-section-title">Faculty Member Record</h2>
              <p className="cbm-section-subtitle">
                Departmental affiliation and official contact credentials
              </p>
            </div>
          </div>

          {/* Details Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 16 }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
              <div style={{ width: 32, height: 32, borderRadius: 6, backgroundColor: 'var(--gold-subtle)', color: 'var(--gold-text)', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid var(--gold-border)', flexShrink: 0 }}>
                <UserCheck size={15} />
              </div>
              <div>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Faculty Name</span>
                <p style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-heading)', margin: '1px 0 0 0' }}>{user?.name || 'Faculty Member'}</p>
                <span style={{ fontSize: 11.5, color: 'var(--gold-text)', fontWeight: 600 }}>{user?.designation || 'Faculty Member'}</span>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
              <div style={{ width: 32, height: 32, borderRadius: 6, backgroundColor: 'var(--gold-subtle)', color: 'var(--gold-text)', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid var(--gold-border)', flexShrink: 0 }}>
                <Mail size={15} />
              </div>
              <div>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Institutional Email</span>
                <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-heading)', margin: '1px 0 0 0', wordBreak: 'break-all' }}>{user?.email || '—'}</p>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
              <div style={{ width: 32, height: 32, borderRadius: 6, backgroundColor: 'var(--gold-subtle)', color: 'var(--gold-text)', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid var(--gold-border)', flexShrink: 0 }}>
                <Building size={15} />
              </div>
              <div>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Department</span>
                <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-heading)', margin: '1px 0 0 0' }}>
                  {user?.department || 'Computer Science and Engineering (CSE)'}
                </p>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
              <div style={{ width: 32, height: 32, borderRadius: 6, backgroundColor: 'var(--gold-subtle)', color: 'var(--gold-text)', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid var(--gold-border)', flexShrink: 0 }}>
                <Shield size={15} />
              </div>
              <div>
                <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Employee ID</span>
                <p style={{ fontSize: 13, fontWeight: 700, fontFamily: 'monospace', color: 'var(--text-heading)', margin: '1px 0 0 0' }}>{user?.employeeId || user?.employee_id || '—'}</p>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 2: Change Password */}
        <ChangePasswordSection
          subtitle="Update your faculty portal authentication password"
          idPrefix="faculty"
        />
      </div>
    </FacultyLayout>
  );
};

