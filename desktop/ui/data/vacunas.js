/*
 * VACUNAS y ENFERMEDADES comunes en llamadas médicas de EE. UU. (pedido del usuario, 0.3.5). Aparte de su lista.
 * Formato: [inglés (variantes con " / "), español (variantes con ", ", alineadas por posición), definición corta en inglés]
 * Se muestran en Terminology, se resaltan, van al reconocimiento de voz como pista en llamadas médicas y, si el
 * término tiene 2+ palabras o es un acrónimo, se fuerza su traducción en ambos sentidos.
 * Las siglas de vacunas (DTaP, MMR…) se dicen igual en español en EE. UU.; se agrega el nombre en español.
 */
window.VACUNAS = [
  ["DTaP vaccine / DTaP", "vacuna DTaP, DTaP", "Diphtheria, tetanus and whooping cough vaccine for children under 7."],
  ["Tdap vaccine / Tdap", "vacuna Tdap, Tdap", "Tetanus, diphtheria and whooping cough booster for older kids, adults and pregnancy."],
  ["Td vaccine", "vacuna Td", "Tetanus and diphtheria booster every 10 years."],
  ["Tetanus shot", "vacuna contra el tétanos", "Protects against tetanus (lockjaw)."],
  ["IPV / polio vaccine", "IPV, vacuna contra la polio", "Inactivated polio vaccine (shot)."],
  ["MMR vaccine / MMR", "vacuna triple viral (MMR), triple viral (MMR)", "Measles, mumps and rubella vaccine."],
  ["Chickenpox vaccine / varicella vaccine", "vacuna contra la varicela, vacuna contra la varicela", "Protects against chickenpox."],
  ["Hepatitis B vaccine / Hep B vaccine", "vacuna contra la hepatitis B, vacuna contra la hepatitis B", "Series of shots starting at birth."],
  ["Hepatitis A vaccine / Hep A vaccine", "vacuna contra la hepatitis A, vacuna contra la hepatitis A", "Two doses, usually after age 1."],
  ["Hib vaccine", "vacuna contra Hib", "Protects babies against Haemophilus influenzae type b (meningitis)."],
  ["Pneumococcal vaccine", "vacuna contra el neumococo", "Protects against pneumonia and meningitis (PCV, Prevnar)."],
  ["Rotavirus vaccine", "vacuna contra el rotavirus", "Oral drops for babies; prevents severe diarrhea."],
  ["HPV vaccine", "vacuna contra el VPH", "Protects against human papillomavirus (cancers, warts)."],
  ["Meningococcal vaccine", "vacuna contra el meningococo", "Protects against bacterial meningitis (MenACWY, MenB)."],
  ["Flu vaccine / annual flu vaccine", "vacuna contra la gripe, vacuna anual contra la gripe", "Yearly vaccine against influenza."],
  ["COVID-19 vaccine / COVID vaccine", "vacuna contra el COVID-19, vacuna contra el COVID", "Protects against COVID-19."],
  ["RSV vaccine", "vacuna contra el VRS", "Protects older adults, pregnant women and babies against RSV."],
  ["Shingles vaccine", "vacuna contra la culebrilla (herpes zóster)", "Shingrix; two doses for adults 50+."],
  ["Immunizations / vaccinations", "vacunas, vacunas", "Vaccines a person has received."],
  ["Up to date with immunizations / up to date on vaccines", "al día con las vacunas, al día con las vacunas", "Has received every vaccine due for their age."],
  ["Vaccine schedule / immunization schedule", "calendario de vacunación, calendario de vacunación", "Recommended ages for each vaccine."],
  ["Second dose / first dose", "segunda dosis, primera dosis", "Order of the shots in a series."],
];

window.ENFERMEDADES = [
  ["Strep throat", "faringitis estreptocócica", "Throat infection caused by strep bacteria; treated with antibiotics."],
  ["Rapid strep test", "prueba rápida de estreptococo", "Throat swab with results in about 15 minutes."],
  ["Strep test", "prueba de estreptococo", "Throat swab to check for strep bacteria."],
  ["Throat culture", "cultivo de garganta", "Throat swab sent to the lab; results in 1–2 days."],
  ["Throat swab", "muestra de la garganta con hisopo", "Cotton swab rubbed on the back of the throat."],
  ["Swollen lymph nodes / swollen glands", "ganglios linfáticos inflamados, ganglios inflamados", "Lumps in the neck that grow with infection."],
  ["Lymph nodes", "ganglios linfáticos", "Small glands of the immune system (neck, armpits, groin)."],
  ["Tonsils", "amígdalas", "Two glands at the back of the throat."],
  ["Tonsillitis", "amigdalitis", "Infection or swelling of the tonsils."],
  ["Sore throat", "dolor de garganta", "Pain or scratchiness in the throat."],
  ["Low-grade fever", "fiebre baja, febrícula", "Mild fever, about 99.5–100.9 °F (37.5–38.3 °C)."],
  ["High fever", "fiebre alta", "Fever of 103 °F (39.4 °C) or more."],
  ["Measles", "sarampión", "Contagious viral infection with rash and fever."],
  ["Mumps", "paperas", "Viral infection that swells the glands of the face."],
  ["Rubella", "rubéola", "Mild viral rash; dangerous in pregnancy."],
  ["Chickenpox / varicella", "varicela, varicela", "Viral infection with itchy blisters."],
  ["Whooping cough / pertussis", "tos ferina, tos ferina", "Bacterial infection with severe coughing fits."],
  ["Diphtheria", "difteria", "Bacterial throat infection; prevented by vaccine."],
  ["Polio", "polio, poliomielitis", "Viral infection that can cause paralysis."],
  ["Shingles", "culebrilla, herpes zóster", "Painful rash from the chickenpox virus coming back."],
  ["Hepatitis B", "hepatitis B", "Viral liver infection."],
  ["Meningitis", "meningitis", "Infection of the lining of the brain and spinal cord."],
  ["Pneumonia", "neumonía, pulmonía", "Lung infection."],
  ["Bronchitis", "bronquitis", "Inflammation of the airways with cough."],
  ["Ear infection", "infección de oído, otitis", "Common in children; ear pain and fever."],
  ["Pink eye / conjunctivitis", "conjuntivitis, conjuntivitis", "Red, itchy or sticky eye."],
  ["Stomach flu / gastroenteritis", "gastroenteritis, gastroenteritis", "Vomiting and diarrhea from a virus."],
  ["Hand, foot and mouth disease", "enfermedad de manos, pies y boca", "Viral rash and mouth sores in young children."],
  ["Mononucleosis / mono", "mononucleosis, mononucleosis", "Viral infection with fatigue, fever and swollen glands."],
  ["Scarlet fever", "escarlatina", "Strep infection with a red, rough rash."],
  ["RSV", "VRS (virus respiratorio sincitial)", "Respiratory virus; serious in babies and older adults."],
  ["Influenza / flu", "influenza, gripe", "Viral infection with fever, cough and body aches."],
  ["Common cold", "resfriado común, catarro", "Mild viral infection of the nose and throat."],
  ["Nausea", "náuseas", "Feeling like vomiting."],
];

/* Se suman al glosario base con el mismo formato que el resto (tema médico). */
(function () {
  const conv = (list, tema) => list.map(([en, es, d]) => ({ t: en, tr: es, d, dom: "medico", tema }));
  window.GLOSARIO_BASE = (window.GLOSARIO_BASE || []).concat(conv(window.VACUNAS, "Vaccine"), conv(window.ENFERMEDADES, "Condition"));
})();
