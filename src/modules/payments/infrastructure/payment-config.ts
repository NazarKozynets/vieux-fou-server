export interface PaymentConfig {
  monobankToken: string;
  liqpayPublicKey: string;
  liqpayPrivateKey: string;
  publicApiUrl: string;
  returnUrl: string;
  secureUrls: boolean;
  testMode: boolean;
}

function secure(value: string, allowQuery = false): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      (allowQuery || !url.search) &&
      !url.hash &&
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    );
  } catch {
    return false;
  }
}

export function readPaymentConfig(
  env: Record<string, string | undefined> = process.env,
): PaymentConfig {
  const publicApiUrl = (env.PAYMENT_PUBLIC_API_URL ?? '').replace(/\/$/, '');
  const returnUrl = env.PAYMENT_RETURN_URL ?? '';
  return {
    monobankToken: env.MONOBANK_TOKEN?.trim() ?? '',
    liqpayPublicKey: env.LIQPAY_PUBLIC_KEY?.trim() ?? '',
    liqpayPrivateKey: env.LIQPAY_PRIVATE_KEY?.trim() ?? '',
    publicApiUrl,
    returnUrl,
    secureUrls: secure(publicApiUrl) && secure(returnUrl, true),
    testMode: env.PAYMENT_TEST_MODE === 'true',
  };
}
