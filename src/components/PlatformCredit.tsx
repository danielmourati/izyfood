import { cn } from '@/lib/utils';

/** Nome que assina a plataforma em todos os créditos da aplicação. */
export const PLATFORM_CREDIT_NAME = 'Carnaúba Code';

type PlatformCreditProps = {
  className?: string;
  /** Versão enxuta para rodapés estreitos, como a barra lateral. */
  compact?: boolean;
};

export function PlatformCredit({ className, compact = false }: PlatformCreditProps) {
  const year = new Date().getFullYear();

  if (compact) {
    return (
      <p
        className={cn(
          'text-center text-[10px] leading-tight text-muted-foreground',
          className,
        )}
      >
        Desenvolvido por{' '}
        <span className="font-semibold text-foreground/80">{PLATFORM_CREDIT_NAME}</span>
      </p>
    );
  }

  return (
    <div className={cn('text-center text-xs text-muted-foreground', className)}>
      <p className="font-semibold text-foreground/80">Powered by Degust</p>
      <p className="mt-1">
        © {year} Desenvolvido por {PLATFORM_CREDIT_NAME}
      </p>
    </div>
  );
}
