export function LogoMark({ size = 40 }: { size?: number }) {
  return <img src={`${import.meta.env.BASE_URL}logo.svg`} width={size} height={size} alt="" style={{ borderRadius: size * 0.23, display: 'block' }} />;
}

export function Wordmark({ size = 28 }: { size?: number }) {
  return (
    <span className="wordmark" style={{ fontSize: size }}>
      mami
    </span>
  );
}

export const MOTTO = 'Snow happy together';
