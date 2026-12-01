#####################################################################################################################
#   													  	    #
# Instrucciones respecto a datos registrados en las pruebas carga y descarga en una batería LiFePO4 32700 de 6000 mAh #
# 													  	    #
#####################################################################################################################


1. DESCRIPCION DEL EXPERIMENTO:
        -Se realizaron pruebas automáticas que consistieron en 626 ciclos de carga y descarga, con una pausa de 20 minutos entre cada proceso.		
	-El proceso de carga se realizó con un perfil de corriente de carga constante - tensión de carga constante
	(CC-CV), que consistió en una carga a corriente constante de 6 A. Este proceso culmina cuando la corriente de carga alcanza 0,5 A.
	-Tiempo de descanso: Al finalizar la carga, se estableció un tiempo de reposo de 20 minutos.
	-El proceso de descarga se estableció a una corriente de descarga de 6 A y un voltaje de corte de 2,5 V.
	-Tiempo de descanso: Al finalizar la descarga, se estableció un tiempo de reposo de 20 minutos
-----------------------------------------------------------------------------------------------------------------------------------------------------
2. CONTENIDO DE LA CARPETA
	-La carpeta contiene archivos .txt generados durante pruebas automáticas. Dentro de esta carpeta, hay dos subcarpetas: "cargasVF" y "descargasVF".
	-En la carpeta "cargasVF" se encuentran los archivos que corresponden a los procesos de carga de cada ciclo.
	-En la carpeta "descargasVF" se almacenan los archivos relacionados a los procesos de descarga de cada ciclo.
	-Los datos registrados en los tiempos de descanso se guardan en los archivos de descarga.
------------------------------------------------------------------------------------------------------------------------------------------------------

3. FORMATO DE LOS NOMBRES DE LOS ARCHIVOS: 
	-Los archivos siguen el siguiente formato de nombre: "CARGAn" y "DESCARGAn", donde n indica el número del ciclo.
	-Ejemplo: "CARGA48" y "DESCARGA48" corresponden al ciclo número 48, indicando las fases de carga y descarga respectivamente.
------------------------------------------------------------------------------------------------------------------------------------------------------
4. ESTRUTURA DE LOS ARCHIVOS
	-Cada archivo contiene datos organizados en 5 columnas.
	-Primera columna: Tensión de la batería (en voltios).
	-Segunda columna: Corriente de carga (en amperios).
	-Tercera columna: Corriente de descarga (en amperios).
	-Cuarta columna: Temperatura (en grados Celsius).
	-Quinta columna: Marca de tiempo (timestamp) en segundos.
-------------------------------------------------------------------------------------------------------------------------------------------------------
5. EJEMPLO DE ARCHIVO

	CARGA48.txt
	3.021	6.002	0.000	23.713	3808302570.435
	3.039	6.005	0.000	23.812	3808302571.435
	.	.	.	.	.
	.	.	.	.	.	
	.	.	.	.	.
	3.648	0.506	0.002	34.231	3808306035.435
	3.648	0.506	0.002	34.211	3808306036.435

	
	DESCARGA48.txt
	(descanso pos carga)
	3.613	0.000	0.002	34.211	3808306037.435 
	3.603	0.000	0.002	34.270	3808306038.436
	.	.	.	.	.	
	.	.	.	.	.
	.	.	.	.	.
	(descarga)
	3.000	0.000	5.999	33.739	3808310417.435
	2.999	0.000	5.999	33.641	3808310418.435
	.	.	.	.	.
	.	.	.	.	.	
	.	.	.	.	.
	(descanso posdescarga)
	2.770	0.000	0.002	30.092	3808311837.435
	2.770	0.000	0.003	30.190	3808311838.435

-------------------------------------------------------------------------------------------------------------------------------------------------------
6. OBSERVACIONES: 
	-En algunos archivos de carga, por ejemplo,  "CARGA170", el proceso de carga tuvo una duración aproximada de 18 minutos, debido a que la batería ya se encontraba previamente cargada previamente
	-Los procesos de descarga correspondientes a los ciclos 164 al 168 se realizaron a una corriente constante de 1 A, con interrupciones 
	programadas cada 30 minutos, durante un lapso de 10 minutos por pausa.
	-Los procesos de descarga de los ciclos 181 al 183 fueron realizados a una corriente constante de 1 A sin interrupciones.
	-El primer archivo de carga y descarga registrado en este documento corresponde al ciclo numero 48 ya que previamente la bateria fue sometida a 47 ciclos de cargas/descargas manuales.



 

