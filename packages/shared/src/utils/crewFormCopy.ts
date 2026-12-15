// Field copy for the crew expense and ride forms. Web and mobile render the same
// strings from here so the two forms cannot drift apart again.

export const crewFormCopy = {
  expense: {
    plannedHint: "(budget only — won't affect who owes what)",
    splitEmpty: 'Pick at least one person to split with.',
  },
  ride: {
    driverPlaceholder: 'e.g. Sam',
    seatsLabel: 'Open seats',
    seatsPlaceholder: 'e.g. 3',
    departFromPlaceholder: 'e.g. North parking lot',
    whenPlaceholder: 'e.g. Fri 2pm',
    notePlaceholder: 'e.g. Back seat fits two',
    needsOneField: 'Fill in at least one field to post this ride.',
  },
} as const;
