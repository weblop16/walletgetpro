import React from 'react';
import { AssetId } from '../types/wallet';

interface AssetIconProps {
  assetId: AssetId;
  size?: number;
  showNetworkBadge?: boolean;
  className?: string;
}

export const GramDiamondLogo: React.FC<{ size?: number; className?: string }> = ({
  size = 56,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M17.5 14H46.5C48.3 14 49.9 14.9 50.9 16.4L58.4 27.6C59.6 29.4 59.4 31.8 57.9 33.4L34.9 57.7C33.3 59.4 30.7 59.4 29.1 57.7L6.1 33.4C4.6 31.8 4.4 29.4 5.6 27.6L13.1 16.4C14.1 14.9 15.7 14 17.5 14Z"
      fill="#1E96FF"
    />
    <path
      d="M32 21L34.6 28.4L42 31L34.6 33.6L32 41L29.4 33.6L22 31L29.4 28.4L32 21Z"
      fill="#FFFFFF"
    />
  </svg>
);

export const AssetIcon: React.FC<AssetIconProps> = ({
  assetId,
  size = 40,
  showNetworkBadge = true,
  className = '',
}) => {
  const badgeSize = Math.max(14, Math.round(size * 0.42));

  if (assetId === 'usdt') {
    return (
      <div
        className={`relative inline-flex shrink-0 items-center justify-center ${className}`}
        style={{ width: size, height: size }}
      >
        <svg
          width={size}
          height={size}
          viewBox="0 0 40 40"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-label="Tether"
        >
          <circle cx="20" cy="20" r="20" fill="#26A17B" />
          <path
            d="M22.14 21.37V21.36C22.02 21.37 21.41 21.41 20.04 21.41C18.93 21.41 18.14 21.38 17.87 21.36V21.37C13.6 21.18 10.42 20.43 10.42 19.53C10.42 18.63 13.6 17.88 17.87 17.69V20.62C18.15 20.64 18.95 20.69 20.06 20.69C21.38 20.69 22.03 20.63 22.14 20.62V17.69C26.4 17.88 29.57 18.63 29.57 19.53C29.57 20.43 26.4 21.18 22.14 21.37ZM22.14 17.39V14.77H28.11V10.76H11.9V14.77H17.87V17.38C13.04 17.61 9.4 18.57 9.4 19.72C9.4 20.87 13.04 21.83 17.87 22.06V30.43H22.14V22.06C26.96 21.83 30.6 20.87 30.6 19.72C30.6 18.57 26.96 17.61 22.14 17.39Z"
            fill="#FFFFFF"
          />
        </svg>
        {showNetworkBadge && (
          <div
            className="absolute -bottom-0.5 -right-0.5 flex items-center justify-center rounded-full bg-white p-[1.5px] shadow-sm"
            style={{ width: badgeSize, height: badgeSize }}
          >
            <svg viewBox="0 0 24 24" className="h-full w-full" fill="none">
              <circle cx="12" cy="12" r="12" fill="#0098EA" />
              <path
                d="M15.8 7.5H8.2C7.2 7.5 6.6 8.6 7.1 9.4L11.4 16.9C11.7 17.4 12.3 17.4 12.6 16.9L16.9 9.4C17.4 8.6 16.8 7.5 15.8 7.5ZM11.3 14.5L8.9 10.2C8.7 9.8 9 9.3 9.4 9.3H11.3V14.5ZM15.1 10.2L12.7 14.5V9.3H14.6C15 9.3 15.3 9.8 15.1 10.2Z"
                fill="#FFFFFF"
              />
            </svg>
          </div>
        )}
      </div>
    );
  }

  if (assetId === 'gram') {
    return (
      <div
        className={`inline-flex shrink-0 items-center justify-center ${className}`}
        style={{ width: size, height: size }}
      >
        <svg
          width={size}
          height={size}
          viewBox="0 0 40 40"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-label="Gram"
        >
          <circle cx="20" cy="20" r="20" fill="#1E96FF" />
          <path
            d="M14.3 11.5H25.7C26.5 11.5 27.2 11.9 27.6 12.6L30.8 17.4C31.3 18.2 31.2 19.2 30.6 19.9L21.2 29.8C20.5 30.5 19.5 30.5 18.8 29.8L9.4 19.9C8.8 19.2 8.7 18.2 9.2 17.4L12.4 12.6C12.8 11.9 13.5 11.5 14.3 11.5Z"
            fill="#FFFFFF"
          />
          <path
            d="M20 14.4L21.1 17.5L24.2 18.6L21.1 19.7L20 22.8L18.9 19.7L15.8 18.6L18.9 17.5L20 14.4Z"
            fill="#1E96FF"
          />
        </svg>
      </div>
    );
  }

  if (assetId === 'btc') {
    return (
      <div
        className={`inline-flex shrink-0 items-center justify-center ${className}`}
        style={{ width: size, height: size }}
      >
        <svg
          width={size}
          height={size}
          viewBox="0 0 40 40"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-label="Bitcoin"
        >
          <circle cx="20" cy="20" r="20" fill="#F7931A" />
          <g transform="rotate(14 20 20)">
            <path
              d="M24.8 18.1C25.2 15.6 23.3 14.2 20.6 13.4L21.4 10.2L19.4 9.7L18.6 12.8C18.1 12.7 17.6 12.6 17 12.4L17.8 9.3L15.8 8.8L15 12C14.6 11.9 14.1 11.8 13.7 11.7L13.7 11.7L11 11L10.5 13.1C10.5 13.1 12 13.4 11.9 13.5C12.7 13.7 12.8 14.2 12.8 14.6L11.9 18.2C12 18.2 12.1 18.3 12.2 18.3L11.9 18.2L10.6 23.3C10.5 23.6 10.2 24 9.6 23.8C9.6 23.9 8.2 23.5 8.2 23.5L7.2 25.8L9.8 26.4C10.3 26.5 10.7 26.7 11.2 26.8L10.4 30.1L12.4 30.6L13.2 27.4C13.7 27.5 14.3 27.6 14.8 27.8L14 31L16 31.5L16.8 28.2C20.3 28.9 22.9 28.6 24 25.4C24.9 22.9 24 21.4 22.2 20.5C23.5 20.2 24.5 19.3 24.8 18.1ZM20.2 24.4C19.6 26.9 15.4 25.5 14 25.2L15.1 20.8C16.5 21.1 20.9 21.8 20.2 24.4ZM20.9 17.9C20.3 20.2 16.8 19 15.7 18.7L16.7 14.7C17.8 15 21.5 15.5 20.9 17.9Z"
              fill="#FFFFFF"
            />
          </g>
        </svg>
      </div>
    );
  }

  if (assetId === 'bnb') {
    return (
      <div
        className={`inline-flex shrink-0 items-center justify-center ${className}`}
        style={{ width: size, height: size }}
      >
        <svg
          width={size}
          height={size}
          viewBox="0 0 40 40"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-label="BNB"
        >
          <circle cx="20" cy="20" r="20" fill="#F3BA2F" />
          <path
            d="M20 8.5L23.5 12L14.5 21L11 17.5L20 8.5ZM25.5 14L29 17.5L20 26.5L16.5 23L25.5 14ZM20 15.8L22.2 18L20 20.2L17.8 18L20 15.8ZM10.5 20L12.8 22.3L10.5 24.6L8.2 22.3L10.5 20ZM29.5 20L31.8 22.3L29.5 24.6L27.2 22.3L29.5 20ZM20 29L25.5 23.5L29 27L20 36L11 27L14.5 23.5L20 29Z"
            fill="#FFFFFF"
          />
        </svg>
      </div>
    );
  }

  return (
    <div
      className={`inline-flex shrink-0 items-center justify-center ${className}`}
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-label="Ethereum"
      >
        <circle cx="20" cy="20" r="20" fill="#627EEA" />
        <path d="M20 8L19.8 8.7V23.8L20 24L27.2 19.7L20 8Z" fill="#FFFFFF" fillOpacity="0.82" />
        <path d="M20 8L12.8 19.7L20 24V16.6V8Z" fill="#FFFFFF" />
        <path d="M20 25.4L19.9 25.5V31.1L20 31.4L27.2 21.2L20 25.4Z" fill="#FFFFFF" fillOpacity="0.82" />
        <path d="M20 31.4V25.4L12.8 21.2L20 31.4Z" fill="#FFFFFF" />
        <path d="M20 24L27.2 19.7L20 16.6V24Z" fill="#FFFFFF" fillOpacity="0.6" />
        <path d="M12.8 19.7L20 24V16.6L12.8 19.7Z" fill="#FFFFFF" fillOpacity="0.9" />
      </svg>
    </div>
  );
};
