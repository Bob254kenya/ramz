/**
 * Hook to fetch 1000 historical ticks on mount and maintain live updates.
 * Digit 0 is ALWAYS counted — uses defensive getLastDigit.
 */
import { useState, useEffect, useRef, useCallback } from 'react';
import { derivApi, type MarketSymbol } from '@/services/deriv-api';
import { getLastDigit, DIGIT_ANALYSIS_TICK_WINDOW } from '@/services/analysis';

interface TickLoaderState {
  digits: number[];
  prices: number[];
  isLoading: boolean;
  error: string | null;
  tickCount: number;
}

export function useTickLoader(symbol: MarketSymbol, maxTicks: number = DIGIT_ANALYSIS_TICK_WINDOW) {
  const [state, setState] = useState<TickLoaderState>({
    digits: [],
    prices: [],
    isLoading: true,
    error: null,
    tickCount: 0,
  });
  const mountedRef = useRef(true);
  const subscribedRef = useRef(false);

  const loadHistory = useCallback(async () => {
    if (!derivApi.isConnected) {
      setState(prev => ({ ...prev, isLoading: false, error: 'Not connected' }));
      return;
    }

    setState(prev => ({ ...prev, isLoading: true, error: null }));

    try {
      const history = await derivApi.getTickHistory(symbol, maxTicks);
      const prices = history.history.prices || [];
      const digits = prices.map(price => getLastDigit(price)); // Ensure getLastDigit handles 0 correctly

      if (mountedRef.current) {
        setState({
          prices,
          digits,
          isLoading: false,
          error: null,
          tickCount: prices.length,
        });
      }
    } catch (err: any) {
      if (mountedRef.current) {
        setState(prev => ({
          ...prev,
          isLoading: false,
          error: err.message || 'Failed to fetch ticks',
        }));
      }
    }
  }, [symbol, maxTicks]);

  // Live tick subscription
  useEffect(() => {
    mountedRef.current = true;

    loadHistory();

    if (!derivApi.isConnected) return;

    const handler = (data: any) => {
      if (!data.tick || data.tick.symbol !== symbol || !mountedRef.current) return;
      const price = data.tick.quote;
      const digit = getLastDigit(price);

      setState(prev => {
        const newPrices = [...prev.prices, price].slice(-maxTicks);
        const newDigits = [...prev.digits, digit].slice(-maxTicks);
        return {
          ...prev,
          prices: newPrices,
          digits: newDigits,
          tickCount: newPrices.length,
        };
      });
    };

    if (!subscribedRef.current) {
      subscribedRef.current = true;
      derivApi.subscribeTicks(symbol, handler).catch(console.error);
    }

    return () => {
      mountedRef.current = false;
      if (subscribedRef.current) {
        derivApi.unsubscribeTicks(symbol, handler);
        subscribedRef.current = false;
      }
    };
  }, [symbol, maxTicks, loadHistory]);

  return state;
}
