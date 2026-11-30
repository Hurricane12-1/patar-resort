interface SignupChannelPickerProps {
  channels: { email: string; sms: string | null };
  busy: boolean;
  onChoose: (channel: 'email' | 'sms') => void;
  onClose: () => void;
}

const optionStyle = {
  width: '100%',
  padding: '12px 16px',
  borderRadius: 10,
  border: '1px solid #0EA5E9',
  background: '#0369A1',
  color: '#FFFFFF',
  fontSize: 15,
  fontWeight: 600,
  cursor: 'pointer',
} as const;

export default function SignupChannelPicker({ channels, busy, onChoose, onClose }: SignupChannelPickerProps) {
  return (
    <div
      role="presentation"
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(2, 6, 23, 0.72)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        zIndex: 1000,
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="signup-channel-title"
        style={{
          width: '100%',
          maxWidth: 380,
          background: '#1E293B',
          border: '1px solid #334155',
          borderRadius: 16,
          padding: 24,
          color: '#E2E8F0',
        }}
      >
        <h2 id="signup-channel-title" style={{ margin: '0 0 8px', fontSize: 18, fontWeight: 700, color: '#F8FAFC' }}>
          Confirm your account
        </h2>
        <p style={{ margin: '0 0 18px', fontSize: 14, lineHeight: 1.5, color: '#CBD5E1' }}>
          Where should we send your 6-digit code?
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <button type="button" disabled={busy} onClick={() => onChoose('email')} style={{ ...optionStyle, opacity: busy ? 0.6 : 1 }}>
            Email: {channels.email}
          </button>
          {channels.sms && (
            <button type="button" disabled={busy} onClick={() => onChoose('sms')} style={{ ...optionStyle, opacity: busy ? 0.6 : 1 }}>
              Mobile: {channels.sms}
            </button>
          )}
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={onClose}
          style={{
            marginTop: 16,
            width: '100%',
            padding: '10px 16px',
            borderRadius: 10,
            border: '1px solid #475569',
            background: 'transparent',
            color: '#E2E8F0',
            fontSize: 14,
            cursor: 'pointer',
          }}
        >
          Back
        </button>
      </div>
    </div>
  );
}
