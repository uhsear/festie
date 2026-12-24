// Field copy for the crew expense and ride forms. Web and mobile render the same
// strings from here so the two forms cannot drift apart again.

export const crewFormCopy = {
  readOnly: 'This festival has ended. This list is read-only.',
  expense: {
    emptyHint: 'Add a shared cost and Festie works out who owes what.',
    plannedHint: "Budget only. Doesn't change who owes what.",
    needsFields: 'Add a description and an amount to save this expense.',
    splitEmpty: 'Pick at least one person to split with.',
  },
  poll: {
    needsFields: 'Add a question and at least two options.',
    needsScheduleFields: 'Add a question and pick at least two sets.',
  },
  meetingPoint: {
    name: 'Name',
    place: 'Place',
    nameSpoken: 'Meeting point name',
    placeSpoken: 'Meeting point place',
    pinned: 'Pinned on the map',
    removePin: 'Remove pin',
    needsFields: 'Add a name and a place to save this meeting point.',
    needsTime: 'Pick a time, or choose No time.',
  },
  packing: {
    needsFields: 'Type an item name to add it.',
  },
  ride: {
    driverPlaceholder: 'e.g. Sam',
    seatsLabel: 'Open seats',
    seatsPlaceholder: 'e.g. 3',
    departFromPlaceholder: 'e.g. North parking lot',
    whenPlaceholder: 'e.g. Fri 2pm',
    notePlaceholder: 'e.g. Back seat fits two',
    festivalTime: 'Festival time',
    needsOneField: 'Add seats, a place, a time or a note to post this ride.',
  },
} as const;
