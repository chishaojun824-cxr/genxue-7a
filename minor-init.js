/* 将小四门数据合并进主 catalog；必须在 finalizeCatalog() 之后、enrichCatalog() 之前调用，
 * 以免被 finalizeCatalog() 对七年级上册的初始化覆盖。 */
function registerMinorData() {
  MINOR_DATA.subjects.forEach(subject => {
    subject.units = subject.volumes.flatMap(volume => volume.units);
    catalog.subjects.push(subject);
  });
  MINOR_DATA.kps.forEach(item => catalog.knowledgePoints.push(item));
  MINOR_DATA.questions.forEach(item => questionBank.push(item));
  Object.assign(deepContent.units, MINOR_DATA.deep.units || {});
  Object.assign(deepContent.lessons, MINOR_DATA.deep.lessons || {});
}
