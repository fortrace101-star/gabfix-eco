import { apiRequest } from '@/lib/api/client';
import { autocompletePlaces, resolvePlace } from '@/lib/api/places';

jest.mock('@/lib/config', () => ({
  API_BASE_URL: 'https://api.gabfix.test',
  hasApiBaseUrl: true,
}));

jest.mock('@/lib/api/client', () => ({
  apiRequest: jest.fn(),
}));

const request = apiRequest as jest.MockedFunction<typeof apiRequest>;

beforeEach(() => {
  request.mockReset();
});

describe('autocompletePlaces', () => {
  it('posts the input and the session token and returns suggestions', async () => {
    request.mockResolvedValueOnce({
      suggestions: [{ placeId: 'ChIJ1234567890', name: 'Acacia Mall', address: 'Kololo, Kampala' }],
    });

    await expect(autocompletePlaces('acacia', 'session-1')).resolves.toEqual([
      { placeId: 'ChIJ1234567890', name: 'Acacia Mall', address: 'Kololo, Kampala' },
    ]);

    expect(request).toHaveBeenCalledWith('/places/autocomplete', {
      method: 'POST',
      body: { input: 'acacia', sessionToken: 'session-1' },
      timeoutMs: 8000,
    });
  });

  it('returns an empty list when the server omits suggestions', async () => {
    request.mockResolvedValueOnce({});
    await expect(autocompletePlaces('acacia', 'session-1')).resolves.toEqual([]);
  });

  it('lets a 503 places_unavailable reach the caller for the fixture fallback', async () => {
    request.mockRejectedValueOnce(Object.assign(new Error('not configured'), { status: 503 }));
    await expect(autocompletePlaces('acacia', 'session-1')).rejects.toMatchObject({ status: 503 });
  });
});

describe('resolvePlace', () => {
  it('encodes the place id and session token and returns the place', async () => {
    request.mockResolvedValueOnce({
      place: {
        placeId: 'ChIJ1234567890',
        formattedAddress: '14-16 Cooper Road, Kololo, Kampala',
        street: '14-16 Cooper Road',
        area: 'Kololo',
        lat: 0.3346,
        lng: 32.5946,
      },
    });

    const place = await resolvePlace('ChIJ/123 456', 'session-2');

    expect(request).toHaveBeenCalledWith(
      '/places/ChIJ%2F123%20456?session=session-2',
      { method: 'GET', timeoutMs: 8000 },
    );
    expect(place).toMatchObject({ area: 'Kololo', lat: 0.3346, lng: 32.5946 });
  });
});
