import React from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';

export interface AddressPillProps {
  address: string;
  label?: string;
  explorerUrl?: string;
}

export const AddressPill: React.FC<AddressPillProps> = ({ address, label, explorerUrl }) => {
  const [copied, setCopied] = React.useState(false);
  const display =
    label ??
    (address.endsWith('.sui')
      ? address
      : address.length > 14
        ? `${address.slice(0, 6)}…${address.slice(-4)}`
        : address);

  const handleCopy = () => {
    void navigator.clipboard?.writeText(address);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  return (
    <span
      className="inline-flex items-center gap-1 rounded-[4px] border px-2 py-0.5"
      style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}
    >
      <button
        type="button"
        onClick={handleCopy}
        className="tabular-mono inline-flex items-center gap-1.5 text-[11px] transition hover:opacity-85"
        style={{ color: 'var(--text-primary)' }}
        title={`Copy ${address}`}
      >
        <span>{display}</span>
        {copied ? (
          <Check className="h-3 w-3" style={{ color: 'var(--ok)' }} />
        ) : (
          <Copy className="h-3 w-3" style={{ color: 'var(--text-muted)' }} />
        )}
      </button>
      {explorerUrl && (
        <a
          href={explorerUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="transition hover:opacity-85"
          style={{ color: 'var(--text-muted)' }}
          aria-label="View on SuiScan"
        >
          <ExternalLink className="h-3 w-3" />
        </a>
      )}
    </span>
  );
};
