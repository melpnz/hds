// Numeric bounds are observations, not a proven layout repair.
export function prepareRecommendations(data){
  for(const f of data.findings||[]){
    const dimension=c=>/^(?:(?:min|max)-)?(?:width|height)$/.test(c.prop||'')&&/^[\d.]+px$/.test(String(c.a||'').trim());
    const verified=f.cause?.status==='verified'&&typeof f.cause.note==='string'&&f.cause.note.trim();
    const measured=(f.css||[]).filter(c=>dimension(c)&&(c.purpose==='measurement'||!verified));
    if(measured.length){
      f.measuredCss=[...(f.measuredCss||[]),...measured];
      f.css=(f.css||[]).filter(c=>!measured.includes(c));
      f.recommendationNote='Численные габариты — измерения. CSS для фиксации размера не предлагается без подтверждённой причины; проверить растягивание, ограничения и отступы родителя.';
    }
  }
}
