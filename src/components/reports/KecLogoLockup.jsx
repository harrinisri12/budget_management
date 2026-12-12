import React from 'react';
import { KEC_LOGO_DATA_URI } from '../../utils/kecLogo';

export const KecLogoLockup = ({ className = '', style = {} }) => (
  <img
    src={KEC_LOGO_DATA_URI}
    alt="Kongu Engineering College - Transform Yourself"
    className={className}
    style={{ display: 'block', margin: '0 auto', ...style }}
  />
);
