/** Wire contract for isolated treasury review mandates. All amounts are integer MIST strings. */
export type MandateRole = 'maker' | 'risk' | 'treasury' | 'auditor';
export type MandateActor = { id: string; name: string; role: MandateRole };
export type Mandate = {
  version: string;
  limit: string;
  perRequest: string;
  dualAt: string;
  ttlMs: number;
  recipients: { name: string; address: string }[];
};
export type MandateAction = 'approve' | 'reject' | 'withdraw';
export type ControlCommand = { key: string; policy: string } & (
  | { action: 'submit'; reference: string; purpose: string; recipient: string; amount: string }
  | { action: MandateAction; id: string; version: number; note: string }
);
export type ControlEvent = {
  seq: number;
  at: number;
  actor: MandateActor;
  action: MandateAction | 'submit' | 'expire' | 'invalidate';
  note: string;
  id: string;
  version: number;
  heldAfter: string;
  proof?: string;
};
export type MandatePayment = {
  id: string;
  reference: string;
  purpose: string;
  recipient: string;
  amount: string;
  maker: MandateActor;
  createdAt: number;
  expiresAt: number;
  policy: string;
  version: number;
  reviewBasis?: { recipientHeldBefore: string; dualAt: string };
  status: 'pending' | 'approved' | 'rejected' | 'withdrawn' | 'expired' | 'invalidated';
  required: MandateRole[];
  approvals: MandateActor[];
};
export type ControlSnapshot = {
  mode: 'practice' | 'team';
  actor: MandateActor;
  actors?: MandateActor[];
  mandate: Mandate;
  now: number;
  held: string;
  payments: MandatePayment[];
  events: ControlEvent[];
  authorizesExecution: false;
};
