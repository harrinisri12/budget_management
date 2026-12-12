import React, { useState } from 'react';
import { AlertCircle, CheckCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { PasswordInput } from './PasswordInput';
import { Button } from './Button';
import { Modal } from './Modal';

/**
 * Reusable Security & Account Password section shared across
 * Faculty, Admin, and HOD portals with old-password verification
 * and confirmation modal.
 */
export const ChangePasswordSection = ({
  title = 'Security & Account Password',
  subtitle = 'Update your portal authentication password',
  idPrefix = 'account'
}) => {
  const { changePassword } = useAuth();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [message, setMessage] = useState({ text: '', type: '' });
  const [loading, setLoading] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);

  const clearErrorOnEdit = () => {
    if (message.type === 'error') {
      setMessage({ text: '', type: '' });
    }
  };

  const handleFormSubmit = (e) => {
    e.preventDefault();
    setMessage({ text: '', type: '' });

    if (!currentPassword) {
      setMessage({ text: 'Please enter your current password.', type: 'error' });
      return;
    }
    if (!newPassword) {
      setMessage({ text: 'Please enter a new password.', type: 'error' });
      return;
    }
    if (newPassword.length < 6) {
      setMessage({ text: 'Password must be at least 6 characters long.', type: 'error' });
      return;
    }
    if (!confirmPassword) {
      setMessage({ text: 'Please confirm your new password.', type: 'error' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setMessage({ text: 'Passwords do not match.', type: 'error' });
      return;
    }

    setShowConfirmModal(true);
  };

  const handleConfirmPasswordChange = async () => {
    if (loading) return;

    setLoading(true);
    const result = await changePassword(currentPassword, newPassword);
    setLoading(false);
    setShowConfirmModal(false);

    if (result.success) {
      setMessage({
        text: result.message || 'Your account password has been updated successfully.',
        type: 'success'
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } else {
      setMessage({
        text: result.message || 'Failed to update password.',
        type: 'error'
      });
    }
  };

  return (
    <>
      <section className="cbm-section" aria-labelledby={`${idPrefix}-password-heading`}>
        <div className="cbm-section-header">
          <div>
            <h2 id={`${idPrefix}-password-heading`} className="cbm-section-title">
              {title}
            </h2>
            <p className="cbm-section-subtitle">{subtitle}</p>
          </div>
        </div>

        <form onSubmit={handleFormSubmit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {message.text && (
            <div
              role={message.type === 'error' ? 'alert' : 'status'}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '10px 14px',
                borderRadius: 6,
                backgroundColor: message.type === 'error' ? 'var(--danger-bg)' : '#F0FDF4',
                border: message.type === 'error' ? '1px solid rgba(220, 38, 38, 0.2)' : '1px solid rgba(22, 163, 74, 0.2)',
                color: message.type === 'error' ? 'var(--danger-text)' : '#16A34A',
                fontSize: 12.5,
                fontWeight: 600
              }}
            >
              {message.type === 'error' ? <AlertCircle size={15} style={{ flexShrink: 0 }} /> : <CheckCircle size={15} style={{ flexShrink: 0 }} />}
              <span>{message.text}</span>
            </div>
          )}

          <PasswordInput
            id={`${idPrefix}-current-password`}
            label="Current Password"
            placeholder="Enter current password"
            value={currentPassword}
            onChange={(e) => {
              clearErrorOnEdit();
              setCurrentPassword(e.target.value);
            }}
            autoComplete="current-password"
            required
          />

          <PasswordInput
            id={`${idPrefix}-new-password`}
            label="New Password"
            placeholder="Enter at least 6 characters"
            value={newPassword}
            onChange={(e) => {
              clearErrorOnEdit();
              setNewPassword(e.target.value);
            }}
            autoComplete="new-password"
            required
          />

          <PasswordInput
            id={`${idPrefix}-confirm-password`}
            label="Confirm New Password"
            placeholder="Re-enter new password"
            value={confirmPassword}
            onChange={(e) => {
              clearErrorOnEdit();
              setConfirmPassword(e.target.value);
            }}
            autoComplete="new-password"
            required
          />

          <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: 8 }}>
            <Button
              variant="primary"
              type="submit"
              disabled={loading}
              style={{ height: 38, padding: '0 18px', fontSize: 13 }}
            >
              {loading ? 'Updating Password...' : 'Update Password'}
            </Button>
          </div>
        </form>
      </section>

      <Modal
        isOpen={showConfirmModal}
        onClose={() => !loading && setShowConfirmModal(false)}
        title="Confirm Password Change"
        maxWidth="460px"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <p style={{ fontSize: 13.5, color: 'var(--text-body)', margin: 0, lineHeight: 1.55 }}>
            Are you sure you want to change your password?
          </p>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, paddingTop: 12, borderTop: '1px solid var(--border)', flexWrap: 'wrap' }}>
            <Button
              type="button"
              variant="outline"
              disabled={loading}
              onClick={() => setShowConfirmModal(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              isLoading={loading}
              onClick={handleConfirmPasswordChange}
            >
              Yes, Update Password
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
};
