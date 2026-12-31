import { useState } from "react";
import { AppLogo } from "@/components/upi/AppLogo";
import { cn } from "@/lib/utils";

type Props = {
  /** rbi_banks.bank_key, which is also the file name in public/bank-logos. */
  bankKey: string;
  name: string;
  /** Some files are only 16px, so avoid going much above 26. */
  size?: number;
  className?: string;
};

/** A bank's saved logo. Without a file, AppLogo takes over and ends at initials. */
export function BankLogo({ bankKey, name, size = 24, className }: Props) {
  const [failedKey, setFailedKey] = useState<string | null>(null);
  if (failedKey === bankKey) return <AppLogo app={name} size={size} className={className} />;
  return (
    <img
      src={`${import.meta.env.BASE_URL}bank-logos/${bankKey}.png`}
      alt={`${name} logo`}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      onError={() => setFailedKey(bankKey)}
      className={cn("shrink-0 rounded-md bg-white object-contain ring-1 ring-black/5", className)}
      style={{ width: size, height: size }}
    />
  );
}
