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
    <span className="inline-flex items-center gap-1 rounded-full border border-[#BADCFF]/15 bg-[#05090F]/70 px-2.5 py-1">
      <button
        type="button"
        onClick={handleCopy}
        className="tabular-mono inline-flex items-center gap-1.5 text-[11px] text-[#EDF4FC] transition hover:text-[#38BDF8]"
        title={`Copy ${address}`}
      >
        <span>{display}</span>
        {copied ? <Check className="h-3 w-3 text-[#2DD4BF]" /> : <Copy className="h-3 w-3 text-[#7B95B5]" />}
      </button>
      {explorerUrl && (
        <a
          href={explorerUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[#7B95B5] transition hover:text-[#38BDF8]"
          aria-label="View on SuiScan"
        >
          <ExternalLink className="h-3 w-3" />
        </a>
      )}
    </span>
  );
};
