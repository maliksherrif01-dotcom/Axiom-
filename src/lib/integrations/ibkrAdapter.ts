/**
 * AXIOM — Interactive Brokers (IBKR) Adapter Interface (RESERVED / NOT CONNECTED)
 *
 * Clearly separated from MetaApi MT4/MT5 integration.
 * Does NOT claim live connectivity until a real TWS / IB Gateway bridge is configured & tested.
 */

export interface IbkrConnectionStatus {
  provider: 'IBKR_TWS';
  connected: false;
  readOnly: true;
  status: 'NOT_CONNECTED';
  supportedMarkets: string[];
  requiredGateway: string;
  message: string;
}

export function getIbkrAdapterStatus(): IbkrConnectionStatus {
  return {
    provider: 'IBKR_TWS',
    connected: false,
    readOnly: true,
    status: 'NOT_CONNECTED',
    supportedMarkets: ['US_EQUITIES', 'FUTURES', 'OPTIONS', 'FX'],
    requiredGateway: 'IBKR TWS or IB Gateway (local/VPN socket + Client Portal API)',
    message:
      'IBKR adapter interface is reserved for future integration. It is separate from MetaApi MT4/MT5 and is not connected in this environment.',
  };
}
