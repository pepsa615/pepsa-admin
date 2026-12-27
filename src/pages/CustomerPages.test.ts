import { describe, expect, it } from 'vitest';
import { buildAdminOrderPayload } from './CustomerPages.js';

const base = {
  deliveryType: 'interstate',
  mobilityMethod: 'motorcycle',
  interstateServiceType: 'prime_package',
  pickupAddress: '1 Allen Avenue',
  pickupCity: 'Ikeja',
  pickupState: 'Lagos',
  pickupLandmark: '',
  senderName: 'Adaeze Okafor',
  senderPhone: '08030000000',
  senderEmail: 'adaeze@example.com',
  deliveryAddress: '2 Ring Road',
  deliveryCity: 'Ibadan',
  deliveryState: 'Oyo',
  deliveryLandmark: 'Near the gate',
  receiverName: 'Bola Ade',
  receiverPhone: '08050000000',
  receiverEmail: '',
  category: 'Mail and small parcel',
  description: 'Documents',
  weightKg: '2.5',
  quantity: '1',
  handling: 'GENERAL',
  declaredValue: '',
  insuranceConsent: false,
  lengthCm: '30',
  widthCm: '20',
  heightCm: '10',
  reason: 'Walk-in customer order',
};

describe('buildAdminOrderPayload', () => {
  it('builds an interstate CreateOrderDto with service type, contacts and parcel dimensions', () => {
    const { order, error } = buildAdminOrderPayload(base);
    expect(error).toBeUndefined();
    expect(order).toMatchObject({
      deliveryType: 'interstate',
      interstateServiceType: 'prime_package',
      termsAccepted: true,
      pickup: {
        address: '1 Allen Avenue',
        city: 'Ikeja',
        state: 'Lagos',
        country: 'Nigeria',
        contact: { name: 'Adaeze Okafor', phone: '08030000000', email: 'adaeze@example.com' },
      },
      delivery: {
        address: '2 Ring Road',
        landmark: 'Near the gate',
        contact: { name: 'Bola Ade', phone: '08050000000' },
      },
      parcel: {
        category: 'Mail and small parcel',
        handling: 'GENERAL',
        weightKg: 2.5,
        dimensionsCm: { length: 30, width: 20, height: 10 },
      },
    });
    expect(order).not.toHaveProperty('mobilityMethod');
  });

  it('uses mobilityMethod for last mile and omits blank optionals', () => {
    const { order, error } = buildAdminOrderPayload({
      ...base,
      deliveryType: 'last_mile',
      weightKg: '',
      lengthCm: '',
      widthCm: '',
      heightCm: '',
      senderEmail: '',
    });
    expect(error).toBeUndefined();
    expect(order).toMatchObject({ deliveryType: 'last_mile', mobilityMethod: 'motorcycle' });
    expect(order).not.toHaveProperty('interstateServiceType');
  });

  it('rejects identical sender/receiver phones and missing interstate weight', () => {
    expect(buildAdminOrderPayload({ ...base, receiverPhone: '+2348030000000' }).error).toMatch(
      /must be different/,
    );
    expect(buildAdminOrderPayload({ ...base, weightKg: '' }).error).toMatch(/weight/);
    expect(buildAdminOrderPayload({ ...base, pickupAddress: ' ' }).error).toMatch(/Pickup address/);
  });
});
