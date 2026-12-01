import { decodePolyline } from '@/lib/polyline';

describe('decodePolyline', () => {
  // The example from Google's "Encoded Polyline Algorithm Format" page.
  it('decodes the documented example', () => {
    expect(decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@')).toEqual([
      { latitude: 38.5, longitude: -120.2 },
      { latitude: 40.7, longitude: -120.95 },
      { latitude: 43.252, longitude: -126.453 },
    ]);
  });

  it('returns no points for an empty string', () => {
    expect(decodePolyline('')).toEqual([]);
  });
});
