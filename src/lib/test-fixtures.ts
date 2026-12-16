import { addressChangeForm } from "../forms/address-change";
import { initialFormState, setField, type FormState } from "./form-state";

// Local time, so tests don't depend on the machine's time zone.
export const TODAY = new Date(2026, 11, 16);

/** Every askable field of the address change form with a valid answer, in form order. */
export const ANSWERS: Record<string, string> = {
  fullName: "Murugan",
  dateOfBirth: "05/08/1958",
  mobile: "9876543210",
  email: "murugan@example.com",
  "oldAddress.line": "12, Gandhi Street",
  "oldAddress.area": "Gandhi Nagar",
  "oldAddress.city": "Madurai",
  "oldAddress.pincode": "625020",
  "newAddress.line": "4, Lake Road",
  "newAddress.area": "Anna Nagar",
  "newAddress.city": "Chennai",
  "newAddress.district": "Chennai",
  "newAddress.state": "Tamil Nadu",
  "newAddress.pincode": "600040",
  addressProof: "Voter ID",
  jointAccount: "No",
  reason: "Moved to live with my son",
};

/** The address change form with the given fields answered from ANSWERS. */
export function filledState(ids: string[] = Object.keys(ANSWERS)): FormState {
  let state = initialFormState(addressChangeForm);
  for (const id of ids) {
    const { state: next, result } = setField(addressChangeForm, state, id, ANSWERS[id], TODAY);
    if (!result.ok) throw new Error(`Fixture answer for ${id} was rejected: ${result.reason}`);
    state = next;
  }
  return state;
}
