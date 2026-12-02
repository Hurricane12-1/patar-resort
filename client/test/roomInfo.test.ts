import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeSpecsForType } from '../src/lib/offeringSpecs.ts';
import {
  bookingStatusLabel,
  buildRoomInfo,
  describeSpecs,
  listAmenities,
  listImages,
} from '../src/lib/roomInfo.ts';

const room = {
  id: 'room-1',
  name: 'Room 1',
  category: 'Room',
  description: '  Room for up to 2 guests at Rock View Beach Resort.  ',
  rate_php: 3500,
  capacity: 2,
  units: 1,
  images: ['https://example.com/room-1.jpg'],
  amenities: ['Air conditioning', '__img__:https://example.com/x.jpg', ' Free Wi-Fi '],
  specs: { bed_config: '1 Queen Bed', bathroom_type: 'Private En-Suite', view_type: 'Coastal / Garden View' },
};

describe('buildRoomInfo', () => {
  test('shows the card facts for an active room with a checked-in guest', () => {
    const info = buildRoomInfo(room, {
      isActive: true,
      booking: { status: 'checked_in', stay: 'Dec 3 → Dec 5' },
    });

    assert.equal(info.name, 'Room 1');
    assert.equal(info.typeLabel, 'Room');
    assert.equal(info.description, 'Room for up to 2 guests at Rock View Beach Resort.');
    assert.deepEqual(info.details, [
      { label: 'Category', value: 'Room' },
      { label: 'Rate', value: '₱3,500 / night' },
      { label: 'Capacity', value: 'Up to 2 guests' },
      { label: 'Units', value: '1' },
      { label: 'Current status', value: 'Checked in, Dec 3 → Dec 5' },
    ]);
    assert.deepEqual(info.amenities, ['Air conditioning', 'Free Wi-Fi']);
    assert.deepEqual(info.images, ['https://example.com/room-1.jpg']);
  });

  test('reports maintenance over any booking on the room', () => {
    const info = buildRoomInfo(room, {
      isActive: false,
      booking: { status: 'on_hold', stay: 'Dec 3 → Dec 5' },
    });

    assert.equal(info.details.find((row) => row.label === 'Current status')?.value, 'Maintenance');
  });

  test('reports available when no booking is on the room', () => {
    const info = buildRoomInfo(room, { isActive: true, booking: null });

    assert.equal(info.details.find((row) => row.label === 'Current status')?.value, 'Available');
  });

  test('marks missing details as not set instead of filling them in', () => {
    const info = buildRoomInfo(
      {
        name: 'Cottage 2',
        category: null,
        description: '   ',
        rate_php: 0,
        capacity: 0,
        units: null,
        images: [],
        image_url: null,
        amenities: undefined,
        specs: undefined,
      },
      { isActive: true, booking: null },
    );

    assert.equal(info.description, null);
    assert.deepEqual(info.images, []);
    assert.deepEqual(info.amenities, []);
    assert.equal(info.details.find((row) => row.label === 'Category')?.value, 'Not set');
    assert.equal(info.details.find((row) => row.label === 'Rate')?.value, 'Not set');
    assert.equal(info.details.find((row) => row.label === 'Capacity')?.value, 'Not set');
    assert.equal(info.details.find((row) => row.label === 'Units')?.value, '0');
  });
});

describe('describeSpecs', () => {
  test('lists the room features and leaves out the pricing mode', () => {
    const rows = describeSpecs(sanitizeSpecsForType('room', { view_type: 'Coastal / Garden View' }));

    assert.deepEqual(
      rows.map((row) => row.label),
      ['Beds', 'Bathroom', 'View', 'Check-in and check-out'],
    );
    assert.deepEqual(rows[0], { label: 'Beds', value: '1 Queen Bed' });
  });

  test('writes true and false flags as Yes and No', () => {
    const rows = describeSpecs(sanitizeSpecsForType('cottage', { grilling_area: false }));

    assert.ok(rows.some((row) => row.label === 'Grilling area' && row.value === 'No'));
    assert.ok(rows.some((row) => row.label === 'Power outlet' && row.value === 'Yes'));
  });
});

describe('listAmenities and listImages', () => {
  test('keeps trimmed amenity names and drops packed tags', () => {
    assert.deepEqual(listAmenities(['Air conditioning', '__img__:x', ' Free Wi-Fi ', '  ']), [
      'Air conditioning',
      'Free Wi-Fi',
    ]);
    assert.deepEqual(listAmenities('Wi-Fi'), []);
  });

  test('prefers the gallery and falls back to the main image', () => {
    assert.deepEqual(listImages({ images: ['a.jpg', ' ', 3, 'b.jpg'], image_url: 'c.jpg' }), ['a.jpg', 'b.jpg']);
    assert.deepEqual(listImages({ images: [], image_url: 'c.jpg' }), ['c.jpg']);
    assert.deepEqual(listImages({ images: null, image_url: null }), []);
  });
});

describe('bookingStatusLabel', () => {
  test('names each booking status the way the room card does', () => {
    assert.equal(bookingStatusLabel('on_hold'), 'On hold');
    assert.equal(bookingStatusLabel('pending'), 'Pending');
    assert.equal(bookingStatusLabel('checked_in'), 'Checked in');
    assert.equal(bookingStatusLabel('confirmed'), 'Booked');
  });
});
