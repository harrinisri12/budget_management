import React from 'react';
import { KEC_REPORT_LOGO_URL } from '../../utils/kecLogo';

export const KecLogoLockup = ({ className = '', style = {} }) => (
  <img
    src={KEC_REPORT_LOGO_URL}
    alt="Kongu Engineering College - Transform Yourself"
    className={className}
    style={{ display: 'block', margin: '0 auto', ...style }}
  />
);
