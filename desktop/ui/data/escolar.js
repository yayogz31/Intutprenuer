/*
 * TEMA ESCOLAR (pedido del usuario, 0.3.6): llamadas con escuelas, maestros, consejeros y el distrito escolar.
 * Aparte de la lista del usuario. Formato del glosario: [inglés (variantes con " / "), español (variantes con ", ",
 * alineadas por posición), definición corta en inglés]. Se muestran en Terminology, se resaltan, van al reconocimiento
 * de voz como pista y, si tienen 2+ palabras, se fuerza su traducción en ambos sentidos.
 */
window.ESCOLAR = [
  ["Parent-teacher conference / parent teacher conference", "junta de padres y maestros, junta de padres y maestros", "Meeting between the parents and the teacher about the student's progress."],
  ["Report card / report cards", "boleta de calificaciones, boletas de calificaciones", "Document with the student's grades for the term."],
  ["Progress report", "reporte de progreso", "Mid-term report on how the student is doing."],
  ["School counselor / guidance counselor", "consejero escolar, consejero escolar", "Staff member who helps students with school, college and personal issues."],
  ["Assistant principal / vice principal", "subdirector, subdirector", "Second in charge of the school."],
  ["Principal", "director, directora", "Head of the school."],
  ["Teacher / teachers", "maestro, maestros", "Person who teaches a class."],
  ["Substitute teacher", "maestro suplente", "Teacher who covers when the regular teacher is absent."],
  ["Teacher's aide / paraprofessional", "asistente de maestro, asistente de maestro", "Helper in the classroom."],
  ["School district", "distrito escolar", "Local agency that runs the public schools."],
  ["School board", "consejo escolar", "Elected board that governs the school district."],
  ["Elementary school", "escuela primaria", "Grades K–5 (about ages 5–11)."],
  ["Middle school / junior high", "escuela secundaria, escuela secundaria", "Grades 6–8 (about ages 11–14)."],
  ["High school", "preparatoria", "Grades 9–12 (about ages 14–18)."],
  ["Kindergarten", "kínder", "First year of elementary school (age 5)."],
  ["Pre-K / preschool", "preescolar, preescolar", "School before kindergarten."],
  ["Homework", "tarea", "Work to do at home."],
  ["Attendance", "asistencia", "Whether the student comes to school."],
  ["Absence / absences", "falta, faltas", "Day the student did not come to school."],
  ["Excused absence", "falta justificada", "Absence with a valid reason (illness, appointment) and a note."],
  ["Unexcused absence", "falta injustificada", "Absence without a valid reason."],
  ["Tardy / tardies", "retardo, retardos", "Arriving late to class."],
  ["Truancy", "ausentismo escolar", "Missing school without permission repeatedly."],
  ["Detention", "castigo después de clases", "Staying at school as a consequence."],
  ["In-school suspension", "suspensión dentro de la escuela", "Student stays at school but out of class."],
  ["Out-of-school suspension", "suspensión fuera de la escuela", "Student cannot come to school for some days."],
  ["Expulsion", "expulsión", "Student is removed from the school."],
  ["Bullying", "acoso escolar", "Repeated hurtful behavior by other students."],
  ["IEP / Individualized Education Program", "IEP, Programa de Educación Individualizado", "Special education plan with services and goals."],
  ["504 plan", "plan 504", "Accommodations for a student with a disability (not special education)."],
  ["Special education", "educación especial", "Services for students with disabilities."],
  ["Speech therapy", "terapia del habla", "Help with speaking and language."],
  ["Special education evaluation", "evaluación de educación especial", "Testing to see if the student needs services."],
  ["Accommodations", "adaptaciones", "Changes that help a student learn (extra time, seating)."],
  ["ESL / English as a second language", "ESL, inglés como segundo idioma", "Classes for students learning English."],
  ["English learner / ELL", "estudiante de inglés, estudiante de inglés", "Student who is learning English."],
  ["Bilingual program / dual language program", "programa bilingüe, programa de lenguaje dual", "Classes in two languages."],
  ["Field trip", "excursión escolar", "Class outing outside the school."],
  ["Permission slip", "hoja de permiso", "Form the parent signs to allow an activity."],
  ["School bus", "autobús escolar", "Bus that takes students to and from school."],
  ["Bus stop", "parada del autobús", "Where the student gets on the bus."],
  ["Drop-off / pick-up", "dejar a los niños, recoger a los niños", "Bringing and picking up the student."],
  ["Free and reduced lunch / free and reduced-price meals", "almuerzo gratuito o a precio reducido, comidas gratuitas o a precio reducido", "Meal program for low-income families."],
  ["School nurse", "enfermera escolar", "Nurse at the school."],
  ["Immunization records / vaccination records", "cartilla de vacunación, cartilla de vacunación", "Proof of vaccines required to enroll."],
  ["Enrollment / registration", "inscripción, inscripción", "Signing the student up for school."],
  ["Proof of residence / proof of address", "comprobante de domicilio, comprobante de domicilio", "Document showing where the family lives (bill, lease)."],
  ["Birth certificate", "acta de nacimiento", "Document needed to enroll."],
  ["School transcript / academic transcript", "historial académico, historial académico", "Official record of classes and grades."],
  ["GPA / grade point average", "promedio, promedio de calificaciones", "Average of the student's grades."],
  ["Class credits / high school credits", "créditos, créditos de preparatoria", "Units earned by passing high school classes."],
  ["Graduation", "graduación", "Finishing high school."],
  ["Diploma", "diploma", "Document given at graduation."],
  ["Standardized test / state test", "examen estandarizado, examen estatal", "Test all students in the state take."],
  ["Summer school", "escuela de verano", "Classes during the summer, often to recover credits."],
  ["After-school program", "programa después de clases", "Activities or care after school ends."],
  ["Tutoring", "tutoría, clases de apoyo", "Extra help with school work."],
  ["Recess", "recreo", "Break time to play outside."],
  ["Cafeteria", "cafetería", "Where students eat lunch."],
  ["Locker", "casillero", "Small storage space at school."],
  ["Backpack", "mochila", "Bag to carry school supplies."],
  ["School supplies", "útiles escolares", "Pencils, notebooks and other materials."],
  ["School uniform / dress code", "uniforme escolar, código de vestimenta", "Clothes rules at school."],
  ["Semester / quarter", "semestre, trimestre", "Parts of the school year."],
  ["School year", "año escolar, ciclo escolar", "From fall to spring."],
  ["PTA / Parent Teacher Association", "PTA, Asociación de Padres y Maestros", "Group of parents and teachers that supports the school."],
  ["Student ID / student ID number", "número de estudiante, número de identificación del estudiante", "Number that identifies the student."],
  // más vocabulario escolar (pedido del usuario, 0.3.18)
  ["Lockdown drill", "simulacro de encierro", "Practice for staying hidden and locked in during a threat."],
  ["Fire drill", "simulacro de incendio", "Practice for leaving the building in a fire."],
  ["Early dismissal / half day", "salida temprano, medio día", "Day when school ends early."],
  ["Nurse's office", "enfermería", "Room where the school nurse sees students."],
  ["Behavior plan / behavior intervention plan", "plan de conducta, plan de intervención conductual", "Plan to help a student improve behavior."],
  ["Suspension hearing / expulsion hearing", "audiencia de suspensión, audiencia de expulsión", "Meeting to decide a long suspension or expulsion."],
  ["Parent portal", "portal para padres", "Website to see grades, attendance and messages."],
  ["Lunch account", "cuenta del almuerzo", "Money on file to pay for school meals."],
  ["School laptop / Chromebook", "computadora de la escuela, Chromebook", "Device the school lends to the student."],
  ["Bus pass", "pase de autobús", "Card or pass to ride the bus."],
  ["Learning disability", "discapacidad de aprendizaje", "Condition that makes reading, writing or math harder."],
  ["Reading level", "nivel de lectura", "How well the student reads for their grade."],
  ["School social worker", "trabajador social escolar", "Staff who helps families with needs at home and at school."],
  ["School psychologist", "psicólogo escolar", "Staff who evaluates learning and emotional needs."],
  ["Home visit", "visita domiciliaria", "Staff visit to the family's home."],
  ["Chronic absenteeism", "ausentismo crónico", "Missing 10% or more of school days."],
];

/* Palabras clave para detectar que la llamada es de la escuela (sin acentos y en minúsculas). */
window.KEYWORDS_ESCOLAR = [
  "school", "escuela", "teacher", "maestro", "maestra", "profesor", "profesora", "student", "estudiante",
  "alumno", "alumna", "class", "clase", "classroom", "salon", "homework", "tarea", "grade", "grades", "calificacion", "calificaciones",
  "report card", "boleta", "attendance", "asistencia", "absent", "ausente", "tardy", "counselor", "consejero", "consejera",
  "kindergarten", "kinder", "elementary", "primaria", "middle school", "secundaria", "high school", "preparatoria", "prepa",
  "recess", "recreo", "detention", "suspension", "suspended", "suspendido", "expelled", "bullying", "acoso", "iep",
  "special education", "educacion especial", "field trip", "excursion", "school bus", "autobus escolar", "enroll", "enrollment", "inscripcion",
  "inscribir", "semester", "semestre", "school district", "distrito escolar", "graduation", "graduacion",
  "esl", "tutoring", "tutoria", "math", "matematicas", "reading", "lectura", "science", "ciencias",
];

/* Términos para el reconocimiento de voz cuando la llamada es escolar. */
window.TERMINOS_ESCOLAR = ["parent-teacher conference", "report card", "school counselor", "principal", "IEP", "504 plan",
  "special education", "attendance", "excused absence", "tardy", "detention", "suspension", "field trip", "permission slip",
  "school district", "enrollment", "free and reduced lunch", "ESL", "GPA", "transcript", "kindergarten", "middle school", "high school"];

/* Se suman al glosario base (tema escolar). */
(function () {
  window.GLOSARIO_BASE = (window.GLOSARIO_BASE || []).concat(window.ESCOLAR.map(([en, es, d]) => ({ t: en, tr: es, d, dom: "escolar", tema: "School" })));
  window.KEYWORDS = window.KEYWORDS || {};
  window.KEYWORDS.escolar = window.KEYWORDS_ESCOLAR;
  window.TERMINOS_TEMA = window.TERMINOS_TEMA || {};
  window.TERMINOS_TEMA.escolar = window.TERMINOS_ESCOLAR;
})();
