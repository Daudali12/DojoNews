function convertClockTime(value, offsetMinutes) {
  const [hours, minutes] = value.split(":");
  const totalMinutes = (Number(hours) * 60 + Number(minutes) + offsetMinutes + 1440) % 1440;
  const localHours = Math.floor(totalMinutes / 60);
  const localMinutes = totalMinutes % 60;
  return `${String(localHours).padStart(2, "0")}:${String(localMinutes).padStart(2, "0")}`;
}

function utcToPakistanTime(value) {
  return convertClockTime(value, 5 * 60);
}

function pakistanTimeToUtc(value) {
  return convertClockTime(value, -5 * 60);
}

export { convertClockTime, utcToPakistanTime, pakistanTimeToUtc };
