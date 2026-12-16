import type { FormDefinition } from "./types.ts";

// Sample Bank is fictional; this form exists to exercise the voice filling flow.
export const addressChangeForm: FormDefinition = {
  id: "address-change",
  title: "Address Change Request",
  organisation: "Sample Bank",
  purpose: "Update the postal address on the person's Sample Bank account.",
  pdfTemplate: "/forms/sample-bank-address-change.pdf",
  sections: [
    {
      id: "personal",
      title: "Account holder",
      spokenTitle: { "ta-IN": "கணக்கு வைத்திருப்பவர்" },
      fields: [
        {
          id: "fullName",
          label: "Full name",
          type: "name",
          required: true,
          spoken: {
            "ta-IN": {
              label: "முழு பெயர்",
              ask: "உங்க முழு பேர் என்ன? பேங்க் கணக்குல இருக்கிற மாதிரியே சொல்லுங்க.",
            },
          },
        },
        {
          id: "dateOfBirth",
          label: "Date of birth",
          type: "date",
          required: true,
          format: "DD/MM/YYYY",
          minAgeYears: 18,
          maxAgeYears: 120,
          spoken: {
            "ta-IN": {
              label: "பிறந்த தேதி",
              ask: "நீங்க பிறந்த தேதி என்ன? நாள், மாசம், வருஷம் சொல்லுங்க.",
            },
          },
        },
        {
          id: "mobile",
          label: "Mobile number",
          type: "phone",
          required: true,
          format: "10-digit Indian mobile number",
          spoken: {
            "ta-IN": { label: "மொபைல் நம்பர்", ask: "உங்க மொபைல் நம்பர் சொல்லுங்க." },
          },
        },
        {
          id: "email",
          label: "Email address",
          type: "email",
          required: false,
          spoken: {
            "ta-IN": {
              label: "ஈமெயில்",
              ask: "உங்களுக்கு ஈமெயில் இருக்கா? இருந்தா சொல்லுங்க. இல்லைன்னா பரவாயில்லை.",
            },
          },
        },
        {
          id: "accountNumber",
          label: "Account number",
          type: "sensitive",
          required: true,
          spoken: { "ta-IN": { label: "கணக்கு எண்" } },
        },
      ],
    },
    {
      id: "oldAddress",
      title: "Old address",
      spokenTitle: { "ta-IN": "பழைய முகவரி" },
      fields: [
        {
          id: "oldAddress.line",
          label: "House number and street",
          type: "addressLine",
          required: true,
          spoken: {
            "ta-IN": {
              label: "வீட்டு எண், தெரு",
              ask: "பழைய வீட்டு நம்பரும் தெரு பேரும் சொல்லுங்க.",
            },
          },
        },
        {
          id: "oldAddress.area",
          label: "Area",
          type: "place",
          required: true,
          spoken: { "ta-IN": { label: "பகுதி", ask: "அது எந்த ஏரியா?" } },
        },
        {
          id: "oldAddress.city",
          label: "City / town",
          type: "place",
          required: true,
          spoken: { "ta-IN": { label: "ஊர்", ask: "எந்த ஊர்?" } },
        },
        {
          id: "oldAddress.pincode",
          label: "Pincode",
          type: "pincode",
          required: true,
          format: "6 digits",
          spoken: {
            "ta-IN": { label: "பின்கோடு", ask: "பழைய முகவரியோட பின்கோடு என்ன?" },
          },
        },
      ],
    },
    {
      id: "newAddress",
      title: "New address",
      spokenTitle: { "ta-IN": "புதிய முகவரி" },
      fields: [
        {
          id: "newAddress.line",
          label: "House number and street",
          type: "addressLine",
          required: true,
          spoken: {
            "ta-IN": {
              label: "வீட்டு எண், தெரு",
              ask: "இப்போ புது வீட்டு நம்பரும் தெரு பேரும் சொல்லுங்க.",
            },
          },
        },
        {
          id: "newAddress.area",
          label: "Area",
          type: "place",
          required: true,
          spoken: { "ta-IN": { label: "பகுதி", ask: "புது வீடு எந்த ஏரியா?" } },
        },
        {
          id: "newAddress.city",
          label: "City / town",
          type: "place",
          required: true,
          spoken: { "ta-IN": { label: "ஊர்", ask: "எந்த ஊர்?" } },
        },
        {
          id: "newAddress.district",
          label: "District",
          type: "place",
          required: true,
          spoken: { "ta-IN": { label: "மாவட்டம்", ask: "எந்த மாவட்டம்?" } },
        },
        {
          id: "newAddress.state",
          label: "State",
          type: "place",
          required: true,
          spoken: { "ta-IN": { label: "மாநிலம்", ask: "எந்த மாநிலம்?" } },
        },
        {
          id: "newAddress.pincode",
          label: "Pincode",
          type: "pincode",
          required: true,
          format: "6 digits",
          spoken: {
            "ta-IN": { label: "பின்கோடு", ask: "புது முகவரியோட பின்கோடு என்ன?" },
          },
        },
      ],
    },
    {
      id: "other",
      title: "Other details",
      spokenTitle: { "ta-IN": "மற்ற விவரங்கள்" },
      fields: [
        {
          id: "addressProof",
          label: "Proof of new address",
          type: "choice",
          required: true,
          options: ["Aadhaar card", "Voter ID", "Ration card", "Electricity bill", "Passport"],
          spoken: {
            "ta-IN": {
              label: "முகவரிச் சான்று",
              ask: "புது முகவரிக்கு என்ன ஆவணம் குடுப்பீங்க? ஆதார் கார்டு, வோட்டர் ஐடி, ரேஷன் கார்டு, கரண்ட் பில், இல்லைன்னா பாஸ்போர்ட்?",
            },
          },
        },
        {
          id: "jointAccount",
          label: "Joint account",
          type: "yesNo",
          required: true,
          spoken: {
            "ta-IN": {
              label: "கூட்டுக் கணக்கு",
              ask: "இந்த கணக்கு உங்க பேர்ல மட்டும் இருக்கா, இல்ல இன்னொருத்தர் பேர்லயும் சேர்த்து இருக்கா?",
            },
          },
        },
        {
          id: "reason",
          label: "Reason for change",
          type: "freeText",
          required: false,
          spoken: {
            "ta-IN": {
              label: "முகவரி மாற்றக் காரணம்",
              ask: "எதுக்காக முகவரி மாத்தறீங்க? சொல்ல விருப்பம் இல்லைன்னா விட்டுடலாம்.",
            },
          },
        },
      ],
    },
  ],
  copyRules: [
    {
      tool: "copy_from_old_address",
      fromSection: "oldAddress",
      toSection: "newAddress",
      identicalWarning: "New address is identical to the old address.",
      sameNumberWarning:
        "Same as the old address value. Ask the person to say this number digit by digit to make sure.",
      identicalHelperWarning:
        "The new address is exactly the same as the old address. Check with the person that the address has really changed.",
      sameNumberHelperWarning:
        "This number is the same as in the old address. Check it with the person: speech recognition sometimes repeats a number it has just heard.",
    },
  ],
};
